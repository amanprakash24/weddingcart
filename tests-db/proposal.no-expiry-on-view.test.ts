/// <reference types="bun-types" />
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { PLATFORM_SCOPE, runInScope } from '@/lib/ownership/scope';
import { dbDescribe, loadApp, type App } from './helpers/app';
import { createFixtures, type Fixtures } from './helpers/fixtures';

// Opening a couple's link never changes the quotation (6 Dec 2026). A sent quotation past its valid-until date SHOWS as expired on
// the link (from the date), but opening it, or trying to accept it or ask for changes, writes no status change and no finance entry.
// The expiry is recorded only by Shaadi Shopping's own side: quotationService applies it when staff open or act on quotations.
dbDescribe('No expiry on link view (real database)', () => {
  let app: App;
  let fx: Fixtures;
  const asPlatform = <T>(fn: () => Promise<T>) => runInScope(PLATFORM_SCOPE, fn);
  const outcome = (p: PromiseLike<unknown>) => Promise.resolve(p).then(() => null, (e: Error) => e);
  const financeRows = (rowId: string) => app.prisma.financeEvent.count({ where: { tableName: 'quotations', rowId } });

  beforeAll(async () => {
    app = await loadApp();
    fx = createFixtures(app);
    await asPlatform(() => fx.purge());
  });
  afterAll(async () => {
    if (app) await asPlatform(() => fx.purge());
  });

  // A sent quotation with a couple's link, whose valid-until date has passed.
  async function overdue(alreadyOpened: boolean) {
    const c = await fx.consultation();
    const q = await fx.sentQuote(c.id);
    const { token } = await app.quotationService.issueCustomerLink(q.id, null);
    await app.prisma.quotation.update({ where: { id: q.id }, data: { validUntil: new Date(Date.now() - 86_400_000), customerViewedAt: alreadyOpened ? new Date() : null } });
    return { c, q, token };
  }

  test('opening, accepting or asking for changes on an overdue link: shown expired, nothing written', async () => {
    await asPlatform(async () => {
      const { proposalService } = await import('@/services/proposal.service');
      const { c, q, token } = await overdue(true);
      const finance = await financeRows(q.id);
      const notes = await app.prisma.activityLog.count({ where: { consultationId: c.id } });

      expect((await proposalService.view(token))?.state).toBe('EXPIRED');
      expect((await outcome(proposalService.accept(token)))?.message).toContain('expired');
      expect((await outcome(proposalService.requestChanges(token, 'Please change the menu')))?.message).toContain('expired');

      expect((await app.prisma.quotation.findUniqueOrThrow({ where: { id: q.id } })).status).toBe('SENT');
      expect(await financeRows(q.id)).toBe(finance);
      expect(await app.prisma.activityLog.count({ where: { consultationId: c.id } })).toBe(notes);
    });
  });

  test('the first time the couple opens an overdue link it is still noted as opened — but the status is not changed', async () => {
    await asPlatform(async () => {
      const { proposalService } = await import('@/services/proposal.service');
      const { q, token } = await overdue(false);
      expect((await proposalService.view(token))?.state).toBe('EXPIRED');
      const row = await app.prisma.quotation.findUniqueOrThrow({ where: { id: q.id } });
      expect(row.customerViewedAt).not.toBeNull(); // "the couple opened it" (decision D6), unchanged
      expect(row.status).toBe('SENT');
    });
  });

  test('Shaadi Shopping’s own side records the expiry: staff opening the quotation marks it EXPIRED', async () => {
    await asPlatform(async () => {
      const { proposalService } = await import('@/services/proposal.service');
      const { q, token } = await overdue(true);
      await proposalService.view(token);
      const finance = await financeRows(q.id);
      expect((await app.quotationService.getById(q.id)).status).toBe('EXPIRED');
      expect(await financeRows(q.id)).toBe(finance + 1);
      expect((await proposalService.view(token))?.state).toBe('EXPIRED'); // the link says the same before and after
    });
  });
});
