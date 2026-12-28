/// <reference types="bun-types" />
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { PLATFORM_SCOPE, runAsSystem, runInScope, type Scope } from '@/lib/ownership/scope';
import { dbDescribe, loadApp, type App } from './helpers/app';
import { createFixtures, type Fixtures } from './helpers/fixtures';

// Enquiry source tracking (Phase 1a, 28 Dec 2026) on a real database: the table's own rules (exactly one record, one touch of each
// kind, cascade with its record, partner link cleared when a partner is deleted), the nested create the public routes use, the CRM
// view, and that another business never sees Shaadi Shopping's touches.
dbDescribe('Enquiry touches (real database)', () => {
  let app: App;
  let fx: Fixtures;
  let venue: Scope;
  const made = { leads: [] as string[], partners: [] as string[], businesses: [] as string[] };
  const asPlatform = <T>(fn: () => Promise<T>) => runInScope(PLATFORM_SCOPE, fn);
  const failure = (p: PromiseLike<unknown>) => Promise.resolve(p).then(() => null, (e: Error) => e);
  const at = new Date('2026-12-27T10:00:00Z');
  const touch = (kind: 'FIRST' | 'LAST_NON_DIRECT', channel: 'DIRECT' | 'CAMPAIGN' | 'PARTNER' | 'ORGANIC_SEARCH', extra: Record<string, unknown> = {}) => ({ kind, channel, ruleVersion: 1, touchedAt: at, ...extra });

  const newLead = async (phone: string, touches: ReturnType<typeof touch>[] = []) => {
    const lead = await asPlatform(() => app.prisma.lead.create({ data: { phone, source: 'dbtest-touches', ...(touches.length ? { touches: { create: touches } } : {}) } }));
    made.leads.push(lead.id);
    return lead;
  };

  beforeAll(async () => {
    app = await loadApp();
    fx = createFixtures(app);
    const business = await app.prisma.business.create({ data: { name: `DBTEST touches venue ${fx.runId}`, kind: 'VENDOR', commercialStatus: 'SAAS' } });
    made.businesses.push(business.id);
    venue = { kind: 'BUSINESS', businessId: business.id, role: 'OWNER' };
  });

  afterAll(async () => {
    if (!app) return;
    await runAsSystem('dbtest cleanup', async () => {
      await app.prisma.enquiryTouch.deleteMany({ where: { leadId: { in: made.leads } } });
      await app.prisma.lead.deleteMany({ where: { id: { in: made.leads } } });
      await app.prisma.growthPartner.deleteMany({ where: { id: { in: made.partners } } });
      await app.prisma.business.deleteMany({ where: { id: { in: made.businesses } } });
    });
  });

  test('a lead is saved with its first and last non-direct touch in one create (the public route path)', async () => {
    const lead = await newLead('9700000101', [touch('FIRST', 'ORGANIC_SEARCH', { referrerHost: 'www.google.co.in' }), touch('LAST_NON_DIRECT', 'CAMPAIGN', { utmSource: 'instagram', utmCampaign: 'venue_week' })]);
    const rows = await asPlatform(() => app.prisma.enquiryTouch.findMany({ where: { leadId: lead.id }, orderBy: { kind: 'asc' } }));
    expect(rows.map((r) => [r.kind, r.channel])).toEqual([
      ['FIRST', 'ORGANIC_SEARCH'],
      ['LAST_NON_DIRECT', 'CAMPAIGN'],
    ]);
  });

  test('the CRM workspace shows the last non-direct touch first, with the first touch beside it; none = Unrecorded', async () => {
    const lead = await newLead('9700000102', [touch('FIRST', 'DIRECT'), touch('LAST_NON_DIRECT', 'CAMPAIGN', { utmCampaign: 'venue_week' })]);
    const ws = await asPlatform(() => app.leadWorkspaceService.getWorkspace('LEAD', lead.id));
    expect(ws.source.last).toMatchObject({ channel: 'CAMPAIGN', label: 'Campaign', detail: 'venue_week' });
    expect(ws.source.first).toMatchObject({ channel: 'DIRECT' });
    const bare = await newLead('9700000103');
    const empty = await asPlatform(() => app.leadWorkspaceService.getWorkspace('LEAD', bare.id));
    expect(empty.source).toEqual({ first: null, last: null });
  });

  test('a touch must belong to exactly one record', async () => {
    const lead = await newLead('9700000104');
    const consultation = await fx.consultation({ name: 'DBTEST touches couple' });
    const none = await failure(runAsSystem('dbtest', () => app.prisma.enquiryTouch.create({ data: touch('FIRST', 'DIRECT') })));
    expect(String(none)).toMatch(/enquiry_touches_one_parent|check constraint/i);
    const two = await failure(runAsSystem('dbtest', () => app.prisma.enquiryTouch.create({ data: { ...touch('FIRST', 'DIRECT'), leadId: lead.id, consultationId: consultation.id } })));
    expect(String(two)).toMatch(/enquiry_touches_one_parent|check constraint/i);
  });

  test('only one touch of each kind per record', async () => {
    const lead = await newLead('9700000105', [touch('FIRST', 'DIRECT')]);
    const again = await failure(runAsSystem('dbtest', () => app.prisma.enquiryTouch.create({ data: { ...touch('FIRST', 'CAMPAIGN'), leadId: lead.id } })));
    expect(again).not.toBeNull();
    expect(await runAsSystem('dbtest', () => app.prisma.enquiryTouch.count({ where: { leadId: lead.id } }))).toBe(1);
  });

  test('removing a record removes its touches; removing a partner keeps the touch and clears only the link', async () => {
    const partner = await app.prisma.growthPartner.create({
      data: { code: `GP-9${String(Date.now()).slice(-6)}`, name: 'DBTEST partner', phone: `96${String(Date.now()).slice(-8)}`, city: 'Patna', category: 'Event Planner', referralTypes: ['clients'], consentAt: at, status: 'APPROVED' },
    });
    made.partners.push(partner.id);
    const lead = await newLead('9700000106', [touch('FIRST', 'PARTNER', { partnerCode: partner.code, growthPartnerId: partner.id })]);
    const referralsBefore = await app.prisma.partnerReferral.count({ where: { partnerId: partner.id } });
    expect(referralsBefore).toBe(0); // a touch with a partner code is never a referral
    await app.prisma.growthPartner.delete({ where: { id: partner.id } });
    const kept = await runAsSystem('dbtest', () => app.prisma.enquiryTouch.findFirst({ where: { leadId: lead.id } }));
    expect(kept).toMatchObject({ channel: 'PARTNER', partnerCode: partner.code, growthPartnerId: null });

    await runAsSystem('dbtest', () => app.prisma.lead.delete({ where: { id: lead.id } }));
    expect(await runAsSystem('dbtest', () => app.prisma.enquiryTouch.count({ where: { leadId: lead.id } }))).toBe(0);
  });

  test("another business never sees Shaadi Shopping's touches", async () => {
    const lead = await newLead('9700000107', [touch('FIRST', 'CAMPAIGN', { utmCampaign: 'venue_week' })]);
    const seen = await runInScope(venue, () => app.prisma.enquiryTouch.findMany({ where: { leadId: lead.id } }));
    expect(seen).toEqual([]);
    const counted = await runInScope(venue, () => app.prisma.enquiryTouch.count({ where: { utmCampaign: 'venue_week' } }));
    expect(counted).toBe(0);
  });
});
