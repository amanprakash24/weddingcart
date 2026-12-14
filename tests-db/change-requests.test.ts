/// <reference types="bun-types" />
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { dbDescribe, loadApp, type App } from './helpers/app';
import { createFixtures, type Fixtures } from './helpers/fixtures';

// Extras and changes after booking (Master instruction §13, D2 + D5, PR #288) on a real database: only the parties a change affects are
// asked, the client approves last, the additional invoice exists only after every required approval, nothing is billed twice, and the
// accepted agreement, its invoices and its payments never move. The database enforces the same gates as the app.
dbDescribe('Extras and changes: approval gates (real database)', () => {
  let app: App;
  let fx: Fixtures;
  let cr: typeof import('@/services/changeRequest.service').changeRequestService;
  let approvals: typeof import('@/services/approval.service').approvalService;
  let quotationId = '';
  let weddingId = '';
  const errorOf = async (p: Promise<unknown>) => (await p.then(() => null, (e: Error) => e)) as Error | null;
  const ss = { party: 'SHAADI_SHOPPING', decision: 'APPROVED', channel: null, givenBy: null, note: null };
  const venue = { party: 'VENUE', decision: 'APPROVED', channel: 'PHONE', givenBy: 'DBTEST venue manager', note: null };
  const client = { party: 'CLIENT', decision: 'APPROVED', channel: 'WHATSAPP', givenBy: 'DBTEST bride', note: null };
  const staff = { role: 'FOUNDER', name: 'DBTEST founder' };
  // Everything the accepted agreement owns: none of it may change because of an extra.
  const agreementState = async () => ({
    agreements: await app.prisma.commercialAgreement.findMany({ where: { quotationId }, orderBy: { id: 'asc' } }),
    invoices: await app.prisma.invoice.findMany({ where: { quotationId }, orderBy: { id: 'asc' }, include: { items: true } }),
    payments: await app.prisma.payment.findMany({ where: { invoice: { quotationId } }, orderBy: { id: 'asc' } }),
  });
  const ask = (title: string, extra: Record<string, unknown> = {}) => cr.create(weddingId, { type: 'EXTRA_SERVICE', title, ...extra }, null, { byClient: false });
  const price = (id: string, description: string, rate: number, affectsVenue: boolean) => cr.price(weddingId, id, { lines: [{ description, quantity: 1, rate, gstPercent: 18 }], affectsVenue }, null);

  beforeAll(async () => {
    app = await loadApp();
    fx = createFixtures(app);
    await fx.purge();
    cr = (await import('@/services/changeRequest.service')).changeRequestService;
    approvals = (await import('@/services/approval.service')).approvalService;
    const c = await fx.consultation({ name: 'DBTEST extras', weddingDate: '2027-09-01', guestCount: 200 });
    const q = await fx.acceptedQuote(c.id, { items: [fx.line('Banquet hall', 80000), fx.line('Veg buffet', 120000)], advance: 50000 });
    quotationId = q.id;
    const booking = await app.quotationService.createBooking(q.id, {}, null);
    const money = await app.agreement.loadAgreementMoney(q.id);
    await app.commercialFlow.recordPaymentForQuotation(q.id, { amount: money.confirmationAmount, method: 'UPI' }, null);
    weddingId = (await app.prisma.wedding.findFirstOrThrow({ where: { sourceBookingId: booking.id } })).id;
  });
  afterAll(async () => {
    if (fx) await fx.purge();
  });

  test('not touching the venue: only Shaadi Shopping and the client are asked — the venue never is', async () => {
    const r = await ask('DBTEST photo booth');
    expect(r).toMatchObject({ status: 'REQUESTED', parties: [] });
    const priced = await price(r.id, 'DBTEST photo booth', 10000, false);
    expect(priced).toMatchObject({ status: 'AWAITING_APPROVALS', subtotal: 10000, gstAmount: 1800, total: 11800, waitingFor: ['SHAADI_SHOPPING'] });
    expect(priced.parties.map((p) => p.party)).toEqual(['SHAADI_SHOPPING', 'CLIENT']);
    expect((await errorOf(cr.record(weddingId, r.id, venue, null, staff)))?.message).toContain("does not need Venue's approval");
    // and the database refuses a venue approval nobody needed
    expect((await errorOf(app.prisma.changeRequestApproval.create({ data: { changeRequestId: r.id, party: 'VENUE', decision: 'APPROVED', channel: 'PHONE', givenBy: 'x y', recordedByRole: 'FOUNDER' } })))?.message).toContain('does not need');
  });

  test('the client approves last — the app and the database refuse it before Shaadi Shopping', async () => {
    const r = (await cr.listForWedding(weddingId)).requests.find((x) => x.title === 'DBTEST photo booth')!;
    expect((await errorOf(cr.record(weddingId, r.id, client, null, staff)))?.message).toContain('must confirm first');
    expect((await errorOf(app.prisma.changeRequestApproval.create({ data: { changeRequestId: r.id, party: 'CLIENT', decision: 'APPROVED', channel: 'PHONE', givenBy: 'x y', recordedByRole: 'FOUNDER' } })))?.message).toContain('before the client');
  });

  test('no invoice until every required approval is in; then one additional invoice, and the agreement never moves', async () => {
    const before = await agreementState();
    const r = (await cr.listForWedding(weddingId)).requests.find((x) => x.title === 'DBTEST photo booth')!;
    const afterSs = await cr.record(weddingId, r.id, ss, null, staff);
    expect(afterSs).toMatchObject({ status: 'AWAITING_APPROVALS', invoice: null, waitingFor: ['CLIENT'] });
    expect(await app.prisma.invoice.count({ where: { changeRequestId: r.id } })).toBe(0);
    // the couple now has it under "Waiting for you"
    expect(await app.prisma.approvalRequest.count({ where: { subjectType: 'CHANGE_REQUEST', subjectId: r.id, status: 'PENDING_CLIENT' } })).toBe(1);
    // the database refuses an additional invoice while an approval is missing
    expect(
      (await errorOf(app.prisma.invoice.create({ data: { invoiceNumber: 'INV-DBTEST-SNEAK', kind: 'ADDITIONAL', status: 'SENT', clientName: 'x', clientPhone: '9000000000', subtotal: 10000, total: 11800, gstAmount: 1800, weddingId, changeRequestId: r.id } })))?.message
    ).toContain('missing an approval');

    const done = await cr.record(weddingId, r.id, client, null, staff);
    expect(done.status).toBe('INVOICED');
    const invoice = await app.prisma.invoice.findUniqueOrThrow({ where: { id: done.invoice!.id }, include: { items: true } });
    expect(invoice).toMatchObject({ kind: 'ADDITIONAL', status: 'SENT', total: 11800, gstAmount: 1800, subtotal: 10000, weddingId, changeRequestId: r.id, quotationId: null });
    expect(invoice.items).toHaveLength(1);
    expect(await app.prisma.approvalRequest.count({ where: { subjectType: 'CHANGE_REQUEST', subjectId: r.id, status: 'APPROVED' } })).toBe(1);
    expect(await agreementState()).toEqual(before);
    // a closed request takes no more decisions, and an approval is never changed or deleted
    expect((await errorOf(cr.record(weddingId, r.id, client, null, staff)))?.message).toContain('closed');
    const a = await app.prisma.changeRequestApproval.findFirstOrThrow({ where: { changeRequestId: r.id } });
    expect((await errorOf(app.prisma.changeRequestApproval.update({ where: { id: a.id }, data: { note: 'changed' } })))?.message).toContain('permanent');
    expect((await errorOf(app.prisma.changeRequestApproval.delete({ where: { id: a.id } })))?.message).toContain('permanent');
  });

  test('touching the venue: the venue must confirm (recorded with who and how) before the client', async () => {
    const r = await ask('DBTEST 50 more plates', { type: 'MORE_GUESTS', agreementLine: 'Veg buffet' });
    const priced = await cr.price(weddingId, r.id, { lines: [{ description: 'DBTEST extra veg plates', quantity: 50, rate: 600 }], affectsVenue: true }, null);
    expect(priced.parties.map((p) => p.party)).toEqual(['SHAADI_SHOPPING', 'VENUE', 'CLIENT']);
    await cr.record(weddingId, r.id, ss, null, staff);
    expect((await errorOf(cr.record(weddingId, r.id, { ...venue, givenBy: '' }, null, staff)))?.message).toContain('Name the person at the venue');
    expect((await errorOf(cr.record(weddingId, r.id, client, null, staff)))?.message).toContain('Venue must confirm first');
    expect(await app.prisma.approvalRequest.count({ where: { subjectType: 'CHANGE_REQUEST', subjectId: r.id } })).toBe(0); // the couple is not asked yet
    const v = await cr.record(weddingId, r.id, venue, null, staff);
    expect(v.parties.find((p) => p.party === 'VENUE')).toMatchObject({ decision: 'APPROVED', channel: 'PHONE', givenBy: 'DBTEST venue manager' });
    expect(v.waitingFor).toEqual(['CLIENT']);
  });

  test('the couple approve in My Wedding: same transaction makes the invoice', async () => {
    const r = (await cr.listForWedding(weddingId)).requests.find((x) => x.title === 'DBTEST 50 more plates')!;
    const user = await app.prisma.user.findFirstOrThrow({ select: { id: true } });
    const w = await app.prisma.wedding.findUniqueOrThrow({ where: { id: weddingId }, select: { customerId: true } });
    await app.prisma.wedding.update({ where: { id: weddingId }, data: { customerId: user.id } });
    try {
      const pending = await app.prisma.approvalRequest.findFirstOrThrow({ where: { subjectType: 'CHANGE_REQUEST', subjectId: r.id, status: 'PENDING_CLIENT' } });
      // the database keeps the two apart: staff cannot write an "in the app" client approval, and the couple's role is only theirs
      expect((await errorOf(app.prisma.changeRequestApproval.create({ data: { changeRequestId: r.id, party: 'CLIENT', decision: 'APPROVED', channel: 'IN_APP', recordedByRole: 'FOUNDER' } })))?.message).toContain('only the couple approve in the app');
      expect((await errorOf(app.prisma.changeRequestApproval.create({ data: { changeRequestId: r.id, party: 'CLIENT', decision: 'APPROVED', channel: 'PHONE', givenBy: 'x y', recordedByRole: 'COUPLE' } })))?.message).toContain('only the couple approve in the app');
      expect((await errorOf(cr.record(weddingId, r.id, client, null, { role: 'COUPLE', name: null })))?.message).toContain('own staff role');
      await approvals.decideForClient(pending.id, user.id, 'APPROVED');
      const after = (await cr.listForWedding(weddingId)).requests.find((x) => x.id === r.id)!;
      expect(after.status).toBe('INVOICED');
      expect(after.parties.find((p) => p.party === 'CLIENT')).toMatchObject({ decision: 'APPROVED', channel: 'IN_APP' });
      expect(after.invoice?.total).toBe(30000);
      // the audit trail: who, in what role, when, how, and what — for every decision on this request
      const trail = await app.prisma.changeRequestApproval.findMany({ where: { changeRequestId: r.id }, orderBy: { createdAt: 'asc' } });
      expect(trail.map((a) => [a.party, a.decision, a.channel, a.givenBy, a.recordedByRole, a.recordedById === user.id])).toEqual([
        ['SHAADI_SHOPPING', 'APPROVED', 'IN_APP', null, 'FOUNDER', false],
        ['VENUE', 'APPROVED', 'PHONE', 'DBTEST venue manager', 'FOUNDER', false],
        ['CLIENT', 'APPROVED', 'IN_APP', null, 'COUPLE', true],
      ]);
      expect(trail.every((a) => a.createdAt instanceof Date)).toBe(true);
      expect(trail[0].recordedByName).toBe('DBTEST founder');
      // and the money audit log names the couple as the actor of their own decision
      const logged = await app.prisma.financeEvent.findFirstOrThrow({ where: { tableName: 'change_request_approvals', rowId: trail[2].id } });
      expect(logged.actorId).toBe(user.id);
    } finally {
      await app.prisma.wedding.update({ where: { id: weddingId }, data: { customerId: w.customerId } });
    }
  });

  test('nothing is billed twice: an agreed service is not an "extra", and a line already on another request is refused', async () => {
    const dup = await ask('DBTEST hall again');
    expect((await errorOf(price(dup.id, 'Banquet hall', 5000, false)))?.message).toContain('already in the accepted agreement');
    expect((await errorOf(price(dup.id, 'DBTEST photo booth', 5000, false)))?.message).toContain('billed twice');
    expect((await cr.listForWedding(weddingId)).requests.find((x) => x.id === dup.id)?.status).toBe('REQUESTED');
  });

  test('a priced request is frozen; a rejection or a withdrawal closes it and bills nothing', async () => {
    const r = await ask('DBTEST fireworks');
    const priced = await price(r.id, 'DBTEST fireworks', 20000, false);
    expect((await errorOf(app.prisma.changeRequest.update({ where: { id: r.id }, data: { total: 1 } })))?.message).toContain('terms cannot change');
    expect((await errorOf(cr.price(weddingId, r.id, { lines: [{ description: 'x x', rate: 1 }], affectsVenue: false }, null)))?.message).toContain('already with the parties');
    expect((await errorOf(cr.record(weddingId, r.id, { ...ss, decision: 'REJECTED' }, null, staff)))?.message).toContain('Say why');
    const rejected = await cr.record(weddingId, r.id, { ...ss, decision: 'REJECTED', note: 'DBTEST not allowed at the venue' }, null, staff);
    expect(rejected).toMatchObject({ status: 'REJECTED', invoice: null });
    expect(priced.total).toBe(23600);
    expect(await app.prisma.invoice.count({ where: { changeRequestId: r.id } })).toBe(0);
    expect((await errorOf(app.prisma.changeRequest.delete({ where: { id: r.id } })))?.message).toContain('never deleted');

    const w = await ask('DBTEST band');
    expect((await errorOf(cr.withdraw(weddingId, w.id, '', null)))?.message).toContain('Say why');
    expect(await cr.withdraw(weddingId, w.id, 'DBTEST couple changed their mind', null)).toMatchObject({ status: 'WITHDRAWN', closedReason: 'DBTEST couple changed their mind' });
  });

  test('a couple ask without a price; staff set the kind when pricing', async () => {
    const r = await cr.create(weddingId, { title: 'DBTEST mehendi artist', type: 'UPGRADE' }, null, { byClient: true });
    expect(r).toMatchObject({ type: 'OTHER', requestedByClient: true, total: null });
    const priced = await cr.price(weddingId, r.id, { lines: [{ description: 'DBTEST mehendi artist', quantity: 1, rate: 7000 }], affectsVenue: false, type: 'EXTRA_SERVICE' }, null);
    expect(priced).toMatchObject({ type: 'EXTRA_SERVICE', total: 7000 });
  });

  test('once its additional invoice is cancelled, the same extra can be raised again', async () => {
    const booth = (await cr.listForWedding(weddingId)).requests.find((x) => x.title === 'DBTEST photo booth')!;
    const iw = (await import('@/services/invoiceWorkflow.service')).invoiceWorkflowService;
    await iw.voidInvoice(weddingId, booth.invoice!.id, { reason: 'DBTEST raised by mistake' }, null);
    expect((await cr.listForWedding(weddingId)).requests.find((x) => x.id === booth.id)?.invoice?.cancelledBy).toMatch(/^CXL-/);
    const again = await ask('DBTEST photo booth again');
    expect((await price(again.id, 'DBTEST photo booth', 10000, false)).status).toBe('AWAITING_APPROVALS');
  });

  test('a client approval recorded by staff is told apart from the couple approving in My Wedding', async () => {
    const booth = (await cr.listForWedding(weddingId)).requests.find((x) => x.title === 'DBTEST photo booth')!;
    const c = booth.parties.find((p) => p.party === 'CLIENT')!;
    expect(c).toMatchObject({ decision: 'APPROVED', channel: 'WHATSAPP', givenBy: 'DBTEST bride', recordedByRole: 'FOUNDER', recordedByName: 'DBTEST founder' });
    expect(c.at).toBeTruthy();
    const plates = (await cr.listForWedding(weddingId)).requests.find((x) => x.title === 'DBTEST 50 more plates')!;
    expect(plates.parties.find((p) => p.party === 'CLIENT')).toMatchObject({ channel: 'IN_APP', givenBy: null, recordedByRole: 'COUPLE' });
  });
});
