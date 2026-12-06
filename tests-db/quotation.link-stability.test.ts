/// <reference types="bun-types" />
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { runInScope } from '@/lib/ownership/scope';
import { dbDescribe, loadApp, type App } from './helpers/app';
import { createFixtures, type Fixtures } from './helpers/fixtures';

// D1 (6 Dec 2026, PR #288): a quotation link the couple already has never changes and never stops working because of normal work —
// the couple asking for changes, staff editing and sending a revision, acceptance, booking, extras and their approvals, additional
// invoices, cancellations and credit notes. Every earlier version stays on record. Nothing retires a shared link — not another
// link, and there is no "turn off" (tests-db/quotation.link-kept.test.ts).
dbDescribe('A shared quotation link stays the same through the whole lifecycle (real database)', () => {
  let app: App;
  let fx: Fixtures;
  let proposal: typeof import('@/services/proposal.service').proposalService;
  let scopeFor: typeof import('@/lib/quotation/proposalEntry').scopeForProposalToken;
  let cr: typeof import('@/services/changeRequest.service').changeRequestService;
  let iw: typeof import('@/services/invoiceWorkflow.service').invoiceWorkflowService;
  let consultationId = '';
  let v1 = '';
  let v2 = '';
  let token = '';
  let staffId = '';
  let linkHash = '';
  let weddingId = '';
  const by = { role: 'FOUNDER', name: 'DBTEST founder' };

  const onLink = async <T>(t: string, fn: () => Promise<T>) => runInScope(await scopeFor(t), fn);
  const viewOf = (t: string) => onLink(t, () => proposal.view(t, { trackView: false }));
  const v1Row = () => app.prisma.quotation.findUniqueOrThrow({ where: { id: v1 }, include: { items: { orderBy: { id: 'asc' } } } });

  beforeAll(async () => {
    app = await loadApp();
    fx = createFixtures(app);
    await fx.purge();
    proposal = (await import('@/services/proposal.service')).proposalService;
    scopeFor = (await import('@/lib/quotation/proposalEntry')).scopeForProposalToken;
    cr = (await import('@/services/changeRequest.service')).changeRequestService;
    iw = (await import('@/services/invoiceWorkflow.service')).invoiceWorkflowService;
    staffId = (await app.prisma.user.findFirstOrThrow({ where: { roles: { some: { role: { in: ['SUPER_ADMIN', 'SALES', 'OPERATIONS'] } } } }, select: { id: true } })).id;
    const c = await fx.consultation({ name: 'DBTEST link stability', weddingDate: '2027-03-14', guestCount: 180 });
    consultationId = c.id;
    v1 = (await fx.sentQuote(c.id, { items: [fx.line('Banquet hall', 90000), fx.line('Veg buffet', 110000)], advance: 50000 })).id;
    token = (await app.quotationService.issueCustomerLink(v1, staffId)).token;
    linkHash = (await v1Row()).customerTokenHash!;
  });
  afterAll(async () => {
    if (fx) await fx.purge();
  });

  test('the couple asking for changes, then staff revising, editing and sending: the same link shows the new version', async () => {
    await onLink(token, () => proposal.requestChanges(token, 'DBTEST please lower the hall price'));
    expect((await viewOf(token))?.number).toBeTruthy();
    const before = await v1Row();
    v2 = (await app.quotationService.revise(v1, staffId)).id;
    await app.quotationService.update(v2, {
      items: [fx.line('Banquet hall', 80000), fx.line('Veg buffet', 110000)],
      advanceAmount: 50000,
      validUntil: new Date(Date.now() + 10 * 86_400_000),
    });
    await app.quotationService.send(v2, staffId);
    const v2Number = (await app.prisma.quotation.findUniqueOrThrow({ where: { id: v2 } })).quotationNumber;
    expect((await viewOf(token))?.number).toBe(v2Number);
    // the earlier version is kept as it was sent — its number, its lines and the couple's link on it
    const after = await v1Row();
    expect(after).toMatchObject({ status: 'SUPERSEDED', quotationNumber: before.quotationNumber, total: before.total, customerTokenHash: linkHash });
    expect(after.items.map((i) => [i.description, i.unitPrice, i.quantity])).toEqual(before.items.map((i) => [i.description, i.unitPrice, i.quantity]));
  });

  test('accepting, booking and the wedding: still the same link', async () => {
    await onLink(token, () => proposal.accept(token));
    const money = await app.agreement.loadAgreementMoney(v2);
    await app.commercialFlow.recordPaymentForQuotation(v2, { amount: money.confirmationAmount, method: 'UPI' }, staffId);
    weddingId = (await app.prisma.wedding.findFirstOrThrow({ where: { sourceBooking: { quotationId: v2 } } })).id;
    expect((await viewOf(token))?.state).toBe('ACCEPTED');
    expect((await v1Row()).customerTokenHash).toBe(linkHash);
  });

  test('extras, approvals, an additional invoice, its cancellation and a credit note never touch the link or the quotations', async () => {
    const snapshot = async () => app.prisma.quotation.findMany({ where: { consultationId }, orderBy: { revision: 'asc' }, include: { items: { orderBy: { id: 'asc' } } } });
    const before = await snapshot();
    const ask = async (title: string) => {
      const r = await cr.create(weddingId, { type: 'EXTRA_SERVICE', title }, null, { byClient: false });
      await cr.price(weddingId, r.id, { lines: [{ description: title, quantity: 1, rate: 12000, gstPercent: 18 }], affectsVenue: false }, staffId);
      await cr.record(weddingId, r.id, { party: 'SHAADI_SHOPPING', decision: 'APPROVED', channel: null, givenBy: null, note: null }, staffId, by);
      return cr.record(weddingId, r.id, { party: 'CLIENT', decision: 'APPROVED', channel: 'PHONE', givenBy: 'DBTEST groom', note: null }, staffId, by);
    };
    const first = await ask('DBTEST live band');
    await iw.voidInvoice(weddingId, first.invoice!.id, { reason: 'DBTEST raised twice' }, staffId);
    const second = await ask('DBTEST live band');
    await iw.issueCreditNote(weddingId, second.invoice!.id, { amount: 2000, reason: 'DBTEST shorter set' }, staffId);
    // a couple's own request for an extra goes through the same link-free path
    await cr.create(weddingId, { title: 'DBTEST fireworks' }, null, { byClient: true });

    expect(await snapshot()).toEqual(before);
    const view = await viewOf(token);
    expect(view?.state).toBe('ACCEPTED');
    expect(view?.number).toBe(before[1].quotationNumber);
  });

  test('staff still see every version of the quotation, in order', async () => {
    const list = await app.quotationService.listForSource('CONSULTATION', consultationId);
    expect(list.map((q) => [q.revision, q.status])).toEqual(expect.arrayContaining([[1, 'SUPERSEDED'], [2, 'ACCEPTED']]));
    expect(list.find((q) => q.id === v2)).toMatchObject({ hasCustomerLink: true, linkOnEarlierVersion: true });
  });
});
