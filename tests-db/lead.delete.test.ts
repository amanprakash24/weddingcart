/// <reference types="bun-types" />
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { PLATFORM_SCOPE, runInScope } from '@/lib/ownership/scope';
import { dbDescribe, loadApp, type App } from './helpers/app';
import { createFixtures, MARKER, type Fixtures } from './helpers/fixtures';

// "Archive lead" on a real database (13 Oct 2026 as "Delete lead"; archive since 6 Dec 2026): the founder takes a lead that is still
// just a lead out of the lists, and NOTHING is deleted: its quotations and their versions, tasks, history, vendor requests and every
// link already shared (the couple's and the vendor's) stay and keep working, and it can be restored. A lead that has a booking is a
// customer record and is refused untouched. Nobody but a founder may do it. The older delete endpoints refuse a lead with a quotation.
dbDescribe('Archive lead (real database)', () => {
  let app: App;
  let fx: Fixtures;
  let svc: ReturnType<typeof import('@/services/leadDeletion.service').createLeadDeletionService>;
  let founderId = '';
  let salesId = '';
  const made = { leads: [] as string[], enquiries: [] as string[] };
  const asPlatform = <T>(fn: () => Promise<T>) => runInScope(PLATFORM_SCOPE, fn);
  const enquiryData = (vendor: { id: string; name: string }, name: string, phone: string) => ({ vendorId: vendor.id, vendorName: vendor.name, vendorCategory: 'Venues', name, phone, city: 'Patna', eventDate: '2026-12-05', eventType: 'Wedding', message: `${MARKER} ${name}` });
  const outcome = (p: PromiseLike<unknown>) => Promise.resolve(p).then(() => null, (e: Error) => e);
  const inInbox = async (id: string, archived = false) => {
    const { leadInboxService } = await import('@/services/leadInbox.service');
    const { data } = await leadInboxService.list({ search: `DBTEST`, archived, take: 200 });
    return data.some((i) => i.id === id);
  };

  beforeAll(async () => {
    app = await loadApp();
    fx = createFixtures(app);
    await asPlatform(() => fx.purge());
    svc = (await import('@/services/leadDeletion.service')).createLeadDeletionService({ db: app.prisma });
    founderId = (await app.prisma.user.create({ data: { name: `DBTEST founder ${fx.runId}`, roles: { create: { role: 'SUPER_ADMIN' } } } })).id;
    salesId = (await app.prisma.user.create({ data: { name: `DBTEST sales ${fx.runId}`, roles: { create: { role: 'SALES' } } } })).id;
  });

  afterAll(async () => {
    if (!app) return;
    await asPlatform(async () => {
      await app.prisma.activityLog.deleteMany({ where: { OR: [{ leadId: { in: made.leads } }, { enquiryId: { in: made.enquiries } }] } });
      await app.prisma.lead.deleteMany({ where: { id: { in: made.leads } } });
      await app.prisma.enquiry.deleteMany({ where: { id: { in: made.enquiries } } });
      await fx.purge();
    });
    await app.prisma.activityLog.deleteMany({ where: { performedById: { in: [founderId, salesId] } } });
    await app.prisma.user.deleteMany({ where: { id: { in: [founderId, salesId] } } });
  });

  test('archiving keeps every quotation, version, task, note, vendor request and shared link — and both links still open', async () => {
    await asPlatform(async () => {
      const [vendor] = await fx.vendors(1);
      const c = await fx.consultation({ name: `DBTEST archive me ${fx.runId}` });
      const first = await fx.sentQuote(c.id, { items: [fx.atWedding(fx.line('Venue hire', 300000, 1, vendor.id, 'Venue'))] });
      const second = await app.quotationService.revise(first.id, null); // a second version
      await app.prisma.quotation.update({ where: { id: second.id }, data: { validUntil: new Date(Date.now() + 10 * 86_400_000) } });
      await app.quotationService.send(second.id, null);
      // (A link on an earlier version keeps working only with PR #288; here the couple's link is on the current version.)
      const { token: coupleToken } = await app.quotationService.issueCustomerLink(second.id, null);
      const { proposalService } = await import('@/services/proposal.service');
      expect(await proposalService.view(coupleToken, { trackView: false })).not.toBeNull();
      await app.prisma.task.create({ data: { title: 'DBTEST call back', context: 'SALES_FOLLOWUP', consultationId: c.id } });
      const { vendorEnquiryService } = await import('@/services/vendorEnquiry.service');
      const { vendorQuotationService: vq } = await import('@/services/vendorQuotation.service');
      await vendorEnquiryService.syncForSource('CONSULTATION', c.id, null);
      const vEnquiry = await app.prisma.vendorEnquiry.findFirstOrThrow({ where: { consultationId: c.id } });
      await vq.prepare(vEnquiry.id, null);
      const vendorToken = (await vq.send(vEnquiry.id, 'https://example.test', null)).url.split('/vendor-quote/')[1];
      const before = {
        quotations: await app.prisma.quotation.findMany({ where: { consultationId: c.id }, orderBy: { id: 'asc' }, select: { id: true, status: true, customerTokenHash: true, supersedesId: true } }),
        items: await app.prisma.quotationItem.count({ where: { quotation: { consultationId: c.id } } }),
        tasks: await app.prisma.task.count({ where: { consultationId: c.id } }),
        notes: await app.prisma.activityLog.count({ where: { consultationId: c.id } }),
        vendor: await app.prisma.vendorEnquiry.findUniqueOrThrow({ where: { id: vEnquiry.id }, select: { quoteTokenHash: true, status: true } }),
      };
      expect(before.quotations.map((q) => q.id).sort()).toEqual([first.id, second.id].sort());
      expect(await inInbox(c.id)).toBe(true);

      const preview = await svc.preview(founderId, 'CONSULTATION', c.id);
      expect(preview).toMatchObject({ name: `DBTEST archive me ${fx.runId}`, archived: false, canDelete: true, blockers: [], kept: { quotations: 2, tasks: 1, vendorEnquiries: 1 } });
      expect(await svc.remove(founderId, 'CONSULTATION', c.id)).toEqual({ archived: true, name: `DBTEST archive me ${fx.runId}` });

      // Nothing deleted, nothing changed.
      const row = await app.prisma.consultation.findUniqueOrThrow({ where: { id: c.id } });
      expect(row.archivedAt).not.toBeNull();
      expect(row.archivedById).toBe(founderId);
      expect(await app.prisma.quotation.findMany({ where: { consultationId: c.id }, orderBy: { id: 'asc' }, select: { id: true, status: true, customerTokenHash: true, supersedesId: true } })).toEqual(before.quotations);
      expect(await app.prisma.quotationItem.count({ where: { quotation: { consultationId: c.id } } })).toBe(before.items);
      expect(await app.prisma.task.count({ where: { consultationId: c.id } })).toBe(before.tasks);
      expect(await app.prisma.activityLog.count({ where: { consultationId: c.id } })).toBe(before.notes + 1); // + "Lead archived"
      expect(await app.prisma.vendorEnquiry.findUniqueOrThrow({ where: { id: vEnquiry.id }, select: { quoteTokenHash: true, status: true } })).toEqual(before.vendor);

      // The links already shared keep working.
      expect((await proposalService.view(coupleToken, { trackView: false }))?.number).toBe(second.quotationNumber);
      expect((await vq.vendorView(vendorToken, 'bot')).lines.length).toBeGreaterThan(0);

      // Out of the lead lists, in Archived; the workspace still opens; archiving twice is refused.
      expect(await inInbox(c.id)).toBe(false);
      expect(await inInbox(c.id, true)).toBe(true);
      const { leadWorkspaceService } = await import('@/services/leadWorkspace.service');
      expect((await leadWorkspaceService.getWorkspace('CONSULTATION', c.id)).subject.archivedAt).not.toBeNull();
      expect((await outcome(svc.remove(founderId, 'CONSULTATION', c.id)))?.message).toContain('already archived');

      // Restored: back in the lists, exactly as it was.
      expect(await svc.restore(founderId, 'CONSULTATION', c.id)).toEqual({ restored: true, name: `DBTEST archive me ${fx.runId}` });
      expect((await app.prisma.consultation.findUniqueOrThrow({ where: { id: c.id } })).archivedAt).toBeNull();
      expect(await inInbox(c.id)).toBe(true);
      expect(await app.prisma.quotation.count({ where: { consultationId: c.id } })).toBe(2);
      expect((await outcome(svc.restore(founderId, 'CONSULTATION', c.id)))?.message).toContain('not archived');
    });
  });

  test('a lead with a booking is a customer record: refused, by name, and nothing is touched', async () => {
    await asPlatform(async () => {
      const c = await fx.consultation({ name: `DBTEST booked ${fx.runId}` });
      const { quotation, booking } = await fx.bookedQuote(c.id);
      const preview = await svc.preview(founderId, 'CONSULTATION', c.id);
      expect(preview.canDelete).toBe(false);
      expect(preview.blockers.join(' ')).toContain('booking');
      const refused = await outcome(svc.remove(founderId, 'CONSULTATION', c.id));
      expect(refused).toMatchObject({ name: 'ConflictError' });
      expect(refused?.message).toContain('customer record');
      expect((await app.prisma.consultation.findUniqueOrThrow({ where: { id: c.id } })).archivedAt).toBeNull();
      expect(await app.prisma.quotation.count({ where: { id: quotation.id } })).toBe(1);
      expect(await app.prisma.booking.count({ where: { id: booking.id } })).toBe(1);
    });
  });

  test('a plain popup lead and a plain enquiry are archived, not deleted', async () => {
    await asPlatform(async () => {
      const [vendor] = await fx.vendors(1);
      const lead = await app.prisma.lead.create({ data: { phone: '9000000002', source: 'dbtest' } });
      const enquiry = await app.prisma.enquiry.create({ data: enquiryData(vendor, 'DBTEST plain enquiry', '9000000003') });
      made.leads.push(lead.id);
      made.enquiries.push(enquiry.id);
      expect(await svc.preview(founderId, 'LEAD', lead.id)).toMatchObject({ name: '9000000002', canDelete: true, kept: { quotations: 0, tasks: 0, notes: 0, vendorEnquiries: 0 } });
      expect(await svc.remove(founderId, 'LEAD', lead.id)).toMatchObject({ archived: true });
      expect(await svc.remove(founderId, 'ENQUIRY', enquiry.id)).toMatchObject({ archived: true, name: 'DBTEST plain enquiry' });
      expect((await app.prisma.lead.findUniqueOrThrow({ where: { id: lead.id } })).archivedAt).not.toBeNull();
      expect((await app.prisma.enquiry.findUniqueOrThrow({ where: { id: enquiry.id } })).archivedAt).not.toBeNull();
    });
  });

  test('only a founder: Sales and an unknown person can neither look, archive nor restore', async () => {
    await asPlatform(async () => {
      const c = await fx.consultation({ name: `DBTEST not yours ${fx.runId}` });
      for (const actor of [salesId, '00000000-0000-4000-8000-000000000000']) {
        expect((await outcome(svc.preview(actor, 'CONSULTATION', c.id)))?.name).toBe('NotFoundError');
        expect((await outcome(svc.remove(actor, 'CONSULTATION', c.id)))?.name).toBe('NotFoundError');
        expect((await outcome(svc.restore(actor, 'CONSULTATION', c.id)))?.name).toBe('NotFoundError');
      }
      expect((await app.prisma.consultation.findUniqueOrThrow({ where: { id: c.id } })).archivedAt).toBeNull();
    });
  });

  test('no code path deletes a lead: the services have no delete, the older lists hide archived leads, the database refuses one with a quotation', async () => {
    await asPlatform(async () => {
      const [vendor] = await fx.vendors(1);
      const { leadService } = await import('@/services/lead.service');
      const { enquiryService } = await import('@/services/enquiry.service');
      const { consultationService } = await import('@/services/consultation.service');
      for (const svc of [leadService, enquiryService, consultationService]) expect('delete' in svc).toBe(false);

      // The older admin screen's lists leave archived leads out, like the CRM.
      const lead = await app.prisma.lead.create({ data: { phone: '9000000004', source: 'dbtest' } });
      const enquiry = await app.prisma.enquiry.create({ data: enquiryData(vendor, 'DBTEST old list', '9000000005') });
      const c = await fx.consultation({ name: `DBTEST old list ${fx.runId}` });
      made.leads.push(lead.id);
      made.enquiries.push(enquiry.id);
      for (const [type, id] of [['LEAD', lead.id], ['ENQUIRY', enquiry.id], ['CONSULTATION', c.id]] as const) await svc.remove(founderId, type, id);
      expect((await leadService.list()).data.some((r) => r.id === lead.id)).toBe(false);
      expect((await enquiryService.list({})).data.some((r) => r.id === enquiry.id)).toBe(false);
      expect((await consultationService.list({})).data.some((r) => r.id === c.id)).toBe(false);
      expect(await app.prisma.lead.count({ where: { id: lead.id } })).toBe(1); // archived, still there

      // The final safeguard: the database refuses to delete a lead that has a quotation (quotations → lead is RESTRICT).
      const quoted = await fx.consultation({ name: `DBTEST quoted ${fx.runId}` });
      const quote = await fx.sentQuote(quoted.id);
      expect(await outcome(app.prisma.consultation.delete({ where: { id: quoted.id } }))).not.toBeNull();
      expect(await app.prisma.consultation.count({ where: { id: quoted.id } })).toBe(1);
      expect(await app.prisma.quotation.count({ where: { id: quote.id } })).toBe(1);
    });
  });
});
