/// <reference types="bun-types" />
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { dbDescribe, loadApp, type App } from './helpers/app';
import { createFixtures, type Fixtures } from './helpers/fixtures';

// Reversing a payment recorded by mistake (7 Dec 2026) on a real database: the row stays, marked REVERSED, and stops counting
// everywhere; the invoice, the hold and the books check follow; the database refuses anything else.
dbDescribe('Reversing a payment recorded by mistake (real database)', () => {
  let app: App;
  let fx: Fixtures;
  let rev: typeof import('@/services/paymentCorrection.service').paymentCorrectionService;
  let rec: typeof import('@/services/reconciliation.service').reconciliationService;
  const errorOf = async (p: Promise<unknown>) => (await p.then(() => null, (e: Error) => e)) as Error | null;
  const paymentsOf = (quotationId: string) => app.prisma.payment.findMany({ where: { invoice: { quotationId } }, orderBy: { amount: 'desc' } });

  beforeAll(async () => {
    app = await loadApp();
    fx = createFixtures(app);
    await fx.purge();
    rev = (await import('@/services/paymentCorrection.service')).paymentCorrectionService;
    rec = (await import('@/services/reconciliation.service')).reconciliationService;
  });
  afterAll(async () => {
    if (fx) await fx.purge();
  });

  test('a wrong part-payment: reversed, kept on record, the invoice and the hold go back, and its reference can be used again', async () => {
    const c = await fx.consultation({ name: 'DBTEST reversal hold', weddingDate: '2027-08-01', guestCount: 100 });
    const { quotation } = await fx.bookedQuote(c.id);
    await app.agreement.recordAgreementPayment(quotation.id, { amount: 12300, method: 'UPI', reference: 'DBTEST-DEMO' }, null);
    const held = await app.agreement.loadAgreementMoney(quotation.id);
    expect(held.received).toBe(12300);
    expect(held.holdStartedAt).not.toBeNull();
    const [payment] = await paymentsOf(quotation.id);

    // a reason is required
    expect((await errorOf(rev.reversePayment({ quotationId: quotation.id }, payment.id, { reason: ' ' }, null)))?.message).toMatch(/why/i);
    // another record's payment is not found from here
    expect((await errorOf(rev.reversePayment({ quotationId: 'not-this-quotation' }, payment.id, { reason: 'DBTEST wrong' }, null)))?.name).toMatch(/NotFound/);

    const result = await rev.reversePayment({ quotationId: quotation.id }, payment.id, { reason: 'DBTEST demo entry, no money received' }, null);
    expect(result).toMatchObject({ total: 12300, confirmationShortfall: null, reversed: [{ amount: 12300 }] });

    const kept = await app.prisma.payment.findUniqueOrThrow({ where: { id: payment.id } });
    expect(kept).toMatchObject({ status: 'REVERSED', amount: 12300, reference: 'DBTEST-DEMO', reversalReason: 'DBTEST demo entry, no money received' });
    expect(kept.reversedAt).not.toBeNull();
    const invoice = await app.prisma.invoice.findUniqueOrThrow({ where: { id: kept.invoiceId } });
    expect(invoice.status).toBe('SENT'); // it was issued when paid; nothing is received now

    const after = await app.agreement.loadAgreementMoney(quotation.id);
    expect(after.received).toBe(0);
    expect(after.state).toBe('NOT_STARTED');
    expect(after.holdStartedAt).toBeNull(); // a wrong entry no longer holds the date
    expect(after.payments).toEqual([]);
    expect(after.reversedPayments).toMatchObject([{ id: payment.id, amount: 12300, reversalReason: 'DBTEST demo entry, no money received' }]);

    // twice is refused
    expect((await errorOf(rev.reversePayment({ quotationId: quotation.id }, payment.id, { reason: 'DBTEST again' }, null)))?.message).toMatch(/already deleted/);
    // the real payment can be recorded with the same reference
    await app.agreement.recordAgreementPayment(quotation.id, { amount: 5000, method: 'UPI', reference: 'DBTEST-DEMO' }, null);
    expect((await app.agreement.loadAgreementMoney(quotation.id)).received).toBe(5000);

    // the timeline says what happened
    const note = await app.prisma.activityLog.findFirst({ where: { summary: { startsWith: 'Payment deleted (recorded by mistake): ₹12,300' } } });
    expect(note?.summary).toContain('DBTEST demo entry');
  });

  test('a receipt split over the advance and the balance is reversed whole; the hold restarts from the first payment still counted', async () => {
    const c = await fx.consultation({ name: 'DBTEST reversal split', weddingDate: '2027-08-02', guestCount: 100 });
    const { quotation } = await fx.bookedQuote(c.id);
    const agreement = await app.prisma.commercialAgreement.findFirstOrThrow({ where: { quotationId: quotation.id, confirmationId: null } });
    const early = new Date('2026-12-01T06:00:00Z');
    await app.agreement.recordAgreementPayment(quotation.id, { amount: 1000, method: 'CASH', paidAt: early }, null);
    // a later receipt bigger than the rest of the advance: part on the advance, the rest on the balance invoice
    await app.agreement.recordAgreementPayment(quotation.id, { amount: agreement.confirmationAmount + 2000, method: 'BANK_TRANSFER', reference: 'DBTEST-SPLIT', paidAt: new Date('2026-12-03T06:00:00Z') }, null);
    const split = (await paymentsOf(quotation.id)).filter((p) => p.reference === 'DBTEST-SPLIT');
    expect(split).toHaveLength(2);

    // the first (real) payment is reversed while the split one stays: the hold now starts at the split payment
    const first = (await paymentsOf(quotation.id)).find((p) => p.amount === 1000)!;
    await rev.reversePayment({ quotationId: quotation.id }, first.id, { reason: 'DBTEST typed twice' }, null);
    let money = await app.agreement.loadAgreementMoney(quotation.id);
    expect(money.holdStartedAt).toBe('2026-12-03T06:00:00.000Z');

    const res = await rev.reversePayment({ quotationId: quotation.id }, split[1].id, { reason: 'DBTEST wrong agreement' }, null);
    expect(res.total).toBe(agreement.confirmationAmount + 2000);
    expect(res.reversed).toHaveLength(2);
    expect((await paymentsOf(quotation.id)).every((p) => p.status === 'REVERSED')).toBe(true);
    money = await app.agreement.loadAgreementMoney(quotation.id);
    expect(money.received).toBe(0);
    expect(money.holdStartedAt).toBeNull();
    const invoices = await app.prisma.invoice.findMany({ where: { quotationId: quotation.id } });
    expect(invoices.every((i) => i.status === 'SENT')).toBe(true); // PAID and PARTIALLY_PAID went back
  });

  test('after the booking became a wedding: the wedding stays, the shortfall is reported, and the books check stays clean', async () => {
    const c = await fx.consultation({ name: 'DBTEST reversal wedding', weddingDate: '2027-08-03', guestCount: 100 });
    const { quotation } = await fx.bookedQuote(c.id);
    const money = await app.agreement.loadAgreementMoney(quotation.id);
    const outcome = await app.commercialFlow.recordPaymentForQuotation(quotation.id, { amount: money.confirmationAmount, method: 'UPI', reference: 'DBTEST-WED' }, null);
    expect(outcome.confirmation.confirmed).toBe(true);
    const weddingId = outcome.confirmation.weddingId!;
    const [payment] = await paymentsOf(quotation.id);

    // from the wedding's side (the Money tab route); another wedding cannot reach it
    expect((await errorOf(rev.reversePayment({ weddingId: 'another-wedding' }, payment.id, { reason: 'DBTEST x' }, null)))?.name).toMatch(/NotFound/);
    const res = await rev.reversePayment({ weddingId }, payment.id, { reason: 'DBTEST recorded on the wrong wedding' }, null);
    expect(res.confirmationShortfall).toBe(money.confirmationAmount);

    expect(await app.prisma.wedding.findUnique({ where: { id: weddingId } })).not.toBeNull();
    const after = await app.agreement.loadAgreementMoney(quotation.id);
    expect(after.bookingConfirmed).toBe(true);
    expect(after.received).toBe(0);
    const note = await app.prisma.activityLog.findFirst({ where: { weddingId, summary: { startsWith: 'Payment deleted' } } });
    expect(note?.summary).toContain('The booking stays confirmed');

    // receipts: the reversed payment has none; the wedding's finance shows it as reversed
    const ws = (await import('@/services/weddingWorkspace.service')).weddingWorkspaceService;
    const inv = (await ws.getWorkspace(weddingId)).finance.invoices.find((i) => i.payments.some((p) => p.id === payment.id))!;
    expect(inv.amountPaid).toBe(0);
    expect(inv.payments.find((p) => p.id === payment.id)).toMatchObject({ status: 'REVERSED', reversalReason: 'DBTEST recorded on the wrong wedding' });

    const report = await rec.report();
    const byId = Object.fromEntries(report.checks.map((x) => [x.id, x]));
    const ours = await app.prisma.invoice.findMany({ where: { quotationId: quotation.id }, select: { invoiceNumber: true } });
    const numbers = new Set(ours.map((i) => i.invoiceNumber));
    expect(byId['invoice-status'].items.filter((i) => numbers.has(i.ref))).toEqual([]);
  });

  test('the database refuses: changing a reversed payment, reversing without a reason, changing the amount while reversing, recording one reversed, reversing a Razorpay payment', async () => {
    const c = await fx.consultation({ name: 'DBTEST reversal rules', weddingDate: '2027-08-04', guestCount: 100 });
    const { quotation } = await fx.bookedQuote(c.id);
    await app.agreement.recordAgreementPayment(quotation.id, { amount: 2000, method: 'CASH' }, null);
    await app.agreement.recordAgreementPayment(quotation.id, { amount: 3000, method: 'CASH' }, null);
    const [three, two] = await paymentsOf(quotation.id);

    const raw = (sql: string, ...args: unknown[]) => errorOf(app.prisma.$executeRawUnsafe(sql, ...args));
    expect((await raw(`UPDATE "payments" SET "status" = 'REVERSED', "reversedAt" = now() WHERE "id" = $1`, two.id))?.message).toMatch(/why/);
    expect((await raw(`UPDATE "payments" SET "status" = 'REVERSED', "reversedAt" = now(), "reversalReason" = 'DBTEST', "amount" = 1 WHERE "id" = $1`, two.id))?.message).toMatch(/nothing else/);
    expect((await raw(`UPDATE "payments" SET "reversalReason" = 'DBTEST sneaky' WHERE "id" = $1`, two.id))?.message).toMatch(/only by reversing/);
    expect((await raw(`INSERT INTO "payments" ("id","invoiceId","amount","method","status") VALUES (gen_random_uuid()::text, $1, 10, 'CASH', 'REVERSED')`, two.invoiceId))?.message).toMatch(/never recorded reversed/);

    await rev.reversePayment({ quotationId: quotation.id }, two.id, { reason: 'DBTEST wrong' }, null);
    expect((await raw(`UPDATE "payments" SET "status" = 'SUCCESS' WHERE "id" = $1`, two.id))?.message).toMatch(/cannot be changed/);
    expect((await raw(`UPDATE "payments" SET "reversalReason" = 'DBTEST other' WHERE "id" = $1`, two.id))?.message).toMatch(/cannot be changed/);

    // money that came through Razorpay is refunded there, never reversed here — the app says so, and so does the database
    await app.prisma.$executeRawUnsafe(`UPDATE "payments" SET "razorpayPaymentId" = 'pay_DBTEST_rev' WHERE "id" = $1`, three.id);
    expect((await errorOf(rev.reversePayment({ quotationId: quotation.id }, three.id, { reason: 'DBTEST wrong' }, null)))?.message).toMatch(/Razorpay/);
    expect((await raw(`UPDATE "payments" SET "status" = 'REVERSED', "reversedAt" = now(), "reversalReason" = 'DBTEST' WHERE "id" = $1`, three.id))?.message).toMatch(/Razorpay/);

    // every change is in the finance audit log
    const events = await app.prisma.$queryRawUnsafe<{ reason: string | null; changed: string[] }[]>(`SELECT "reason", "changed" FROM "finance_events" WHERE "tableName" = 'payments' AND "rowId" = $1 AND "action" = 'UPDATE'`, two.id);
    expect(events).toHaveLength(1);
    expect(events[0].reason).toBe('DBTEST wrong');
    expect(events[0].changed).toContain('status');
  });

  test('editing the UTR and the date: both parts of a split receipt change, the hold follows, duplicates refused, the amount never changes', async () => {
    const c = await fx.consultation({ name: 'DBTEST payment edit', weddingDate: '2027-08-05', guestCount: 100 });
    const { quotation } = await fx.bookedQuote(c.id);
    const agreement = await app.prisma.commercialAgreement.findFirstOrThrow({ where: { quotationId: quotation.id, confirmationId: null } });
    await app.agreement.recordAgreementPayment(quotation.id, { amount: 1000, method: 'CASH', reference: 'DBTEST-OTHER', paidAt: new Date('2026-12-04T06:30:00Z') }, null);
    await app.agreement.recordAgreementPayment(quotation.id, { amount: agreement.confirmationAmount + 2000, method: 'UPI', reference: 'DBTEST-TYPO', paidAt: new Date('2026-12-06T06:30:00Z') }, null);
    const split = (await paymentsOf(quotation.id)).filter((p) => p.reference === 'DBTEST-TYPO');
    expect(split).toHaveLength(2);
    const before = await app.agreement.loadAgreementMoney(quotation.id);
    expect(before.holdStartedAt).toBe('2026-12-04T06:30:00.000Z');

    // a reference already used on this agreement is refused
    expect((await errorOf(rev.editPayment({ quotationId: quotation.id }, split[0].id, { reference: 'dbtest-other' }, null)))?.message).toMatch(/already recorded/);

    const res = await rev.editPayment({ quotationId: quotation.id }, split[1].id, { reference: ' DBTEST-UTR-RIGHT ', paidAt: '2026-12-02', reason: 'DBTEST typo' }, null);
    expect(res.changed).toEqual(['reference DBTEST-TYPO → DBTEST-UTR-RIGHT', 'date 6 Dec 2026 → 2 Dec 2026']);
    const after = (await paymentsOf(quotation.id)).filter((p) => p.receiptId === split[0].receiptId);
    expect(after.map((p) => [p.reference, p.paidAt.toISOString(), p.amount, p.status])).toEqual(split.map((p) => ['DBTEST-UTR-RIGHT', '2026-12-02T06:30:00.000Z', p.amount, 'SUCCESS']));
    // the hold now starts at the earlier (edited) date; nothing received changed
    const money = await app.agreement.loadAgreementMoney(quotation.id);
    expect(money.holdStartedAt).toBe('2026-12-02T06:30:00.000Z');
    expect(money.received).toBe(before.received);
    const note = await app.prisma.activityLog.findFirst({ where: { summary: { contains: 'corrected: reference DBTEST-TYPO → DBTEST-UTR-RIGHT' } } });
    expect(note?.summary).toContain('DBTEST typo');

    // the same values again: nothing changes; future dates and reversed payments are refused
    expect((await rev.editPayment({ quotationId: quotation.id }, split[0].id, { reference: 'DBTEST-UTR-RIGHT' }, null)).changed).toEqual([]);
    expect((await errorOf(rev.editPayment({ quotationId: quotation.id }, split[0].id, { paidAt: '2099-01-01' }, null)))?.message).toMatch(/future/);
    const other = (await paymentsOf(quotation.id)).find((p) => p.reference === 'DBTEST-OTHER')!;
    await rev.reversePayment({ quotationId: quotation.id }, other.id, { reason: 'DBTEST wrong' }, null);
    expect((await errorOf(rev.editPayment({ quotationId: quotation.id }, other.id, { reference: 'DBTEST-X' }, null)))?.message).toMatch(/deleted/);
    expect((await errorOf(rev.editPayment({ quotationId: 'not-this-one' }, split[0].id, { reference: 'DBTEST-X' }, null)))?.name).toMatch(/NotFound/);
  });
});
