/// <reference types="bun-types" />
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { runInScope } from '@/lib/ownership/scope';
import { hashCustomerToken } from '@/lib/quotation/proposal';
import { dbDescribe, loadApp, type App } from './helpers/app';
import { createFixtures, type Fixtures } from './helpers/fixtures';

// A shared quotation link never changes and never stops working (decision on PR #288, 6 Dec 2026), on a real database:
// - before it is sent, staff may still discard an unsent link ("Not sent");
// - once sent, "Create another link" keeps the earlier one working, and nothing turns a link off — the database refuses it too;
// - declined (closed), expired or replaced by a newer version: the original link still opens and shows where it stands, with the
//   earlier versions it showed.
dbDescribe('A shared quotation link keeps working (real database)', () => {
  let app: App;
  let fx: Fixtures;
  let proposal: typeof import('@/services/proposal.service').proposalService;
  let scopeFor: typeof import('@/lib/quotation/proposalEntry').scopeForProposalToken;
  let staffId = '';

  const onLink = async <T>(t: string, fn: () => Promise<T>) => runInScope(await scopeFor(t), fn);
  const viewOf = (t: string) => onLink(t, () => proposal.view(t, { trackView: false }));
  // the error message a refused call gives (a Prisma query is only a thenable, so it is wrapped into a real promise first)
  const refusal = (p: PromiseLike<unknown>) => Promise.resolve(p).then(() => 'no error', (e: Error) => e.message);
  const inDays = (n: number) => new Date(Date.now() + n * 86_400_000);
  const draft = async (name: string) => {
    const c = await fx.consultation({ name, weddingDate: '2027-04-18', guestCount: 120 });
    const q = await app.quotationService.create('CONSULTATION', c.id, { items: [fx.line('Banquet hall', 70000)], advanceAmount: 20000, validUntil: inDays(10) }, staffId);
    return q.id;
  };

  beforeAll(async () => {
    app = await loadApp();
    fx = createFixtures(app);
    await fx.purge();
    proposal = (await import('@/services/proposal.service')).proposalService;
    scopeFor = (await import('@/lib/quotation/proposalEntry')).scopeForProposalToken;
    staffId = (await app.prisma.user.findFirstOrThrow({ where: { roles: { some: { role: { in: ['SUPER_ADMIN', 'SALES', 'OPERATIONS'] } } } }, select: { id: true } })).id;
  });
  afterAll(async () => {
    if (fx) await fx.purge();
  });

  test('before it is sent, staff may still discard the link ("Not sent") — every unsent link of it stops working', async () => {
    const id = await draft('DBTEST unsent link');
    const { token: first } = await app.quotationService.prepareShare(id, staffId);
    const { token: again } = await app.quotationService.issueCustomerLink(id, staffId); // "Open WhatsApp again" — still unsent
    expect((await viewOf(first))?.state).toBe('OPEN');
    expect((await viewOf(again))?.state).toBe('OPEN');
    expect(await refusal(app.quotationService.revokeCustomerLink(id))).toContain('Not sent');
    await app.quotationService.cancelShare(id, staffId);
    expect(await viewOf(first)).toBeNull();
    expect(await viewOf(again)).toBeNull();
    expect(await app.prisma.quotationEarlierLink.count({ where: { quotationId: id } })).toBe(0);
  });

  test('once sent: another link keeps the first working, "turn off" is refused, and the database refuses clearing or removing it', async () => {
    const id = await draft('DBTEST sent link');
    const { token: shared } = await app.quotationService.prepareShare(id, staffId);
    await app.quotationService.send(id, staffId);
    const { token: second } = await app.quotationService.issueCustomerLink(id, staffId);
    expect((await viewOf(shared))?.state).toBe('OPEN');
    expect((await viewOf(second))?.state).toBe('OPEN');
    expect(await refusal(app.quotationService.revokeCustomerLink(id))).toContain('keeps working');
    expect(await refusal(app.quotationService.cancelShare(id, staffId))).toContain('not waiting to be shared');

    // straight at the database, past the app
    expect(await refusal(app.prisma.quotation.update({ where: { id }, data: { customerTokenHash: null } }))).toContain('must keep working');
    expect(await refusal(app.prisma.quotation.update({ where: { id }, data: { customerTokenHash: hashCustomerToken('x'.repeat(43)) } }))).toContain('must keep working');
    const kept = await app.prisma.quotationEarlierLink.findFirstOrThrow({ where: { quotationId: id } });
    expect(kept.tokenHash).toBe(hashCustomerToken(shared));
    expect(await refusal(app.prisma.quotationEarlierLink.delete({ where: { id: kept.id } }))).toContain('never removed');
    expect(await refusal(app.prisma.quotationEarlierLink.update({ where: { id: kept.id }, data: { tokenHash: 'x' } }))).toContain('never changed');
    expect((await viewOf(shared))?.state).toBe('OPEN');
  });

  test('declined after a revision: the ORIGINAL link opens, says it is closed, and lists the earlier version', async () => {
    const v1 = await draft('DBTEST closed link');
    const { token } = await app.quotationService.prepareShare(v1, staffId);
    await app.quotationService.send(v1, staffId);
    const v1Number = (await app.prisma.quotation.findUniqueOrThrow({ where: { id: v1 } })).quotationNumber;
    const v2 = (await app.quotationService.revise(v1, staffId)).id;
    await app.quotationService.update(v2, { items: [fx.line('Banquet hall', 65000)], advanceAmount: 20000, validUntil: inDays(10) });
    await app.quotationService.send(v2, staffId);
    await app.quotationService.reject(v2, { reason: 'DBTEST chose another date' }, staffId);

    const view = await viewOf(token);
    expect(view?.state).toBe('CLOSED');
    expect(view?.version).toBe(2);
    expect(view?.history.map((h) => [h.number, h.version, h.total])).toEqual([[v1Number, 1, 70000]]);
    expect(await refusal(onLink(token, () => proposal.accept(token)))).toContain('closed');
    expect(await refusal(onLink(token, () => proposal.requestChanges(token, 'DBTEST cheaper please')))).toContain('closed');
  });

  test('expired: the link opens and says it has expired', async () => {
    const id = await draft('DBTEST expired link');
    const { token } = await app.quotationService.prepareShare(id, staffId);
    await app.quotationService.send(id, staffId);
    await app.prisma.quotation.update({ where: { id }, data: { validUntil: inDays(-1) } });
    expect((await viewOf(token))?.state).toBe('EXPIRED');
    expect((await app.prisma.quotation.findUniqueOrThrow({ where: { id } })).customerTokenHash).toBe(hashCustomerToken(token));
  });
});
