/// <reference types="bun-types" />
import { describe, test, expect, mock } from 'bun:test';
import { NextRequest } from 'next/server';
import { COOKIE_NAME, encodeCookie, nextCookie, touchFromVisit } from '@/lib/attribution/touch';

// Phase 1a (28 Dec 2026): the three public enquiry routes read the `ss_src` cookie and save 0–2 touches with the new record, in the
// same create. Same pattern as app/api/enquiries/route.test.ts: @/lib/prisma and the services are mocked, so this exercises only the
// routes' own logic. Checked here: touches reach the create; no cookie or a broken one changes nothing; the response body is the
// same with and without a cookie; a partner code never makes a referral.

const partnerReferralCreate = mock(async () => ({}));
const growthPartnerFindFirst = mock(async (args: { where: { code: string; status: string } }) =>
  args.where.code === 'GP-1001' && args.where.status === 'APPROVED' ? { id: 'partner-1' } : null
);
mock.module('@/lib/prisma', () => ({
  prisma: {
    loginAttempt: { count: mock(async () => 0), create: mock(async () => ({})) },
    growthPartner: { findFirst: growthPartnerFindFirst },
    partnerReferral: { create: partnerReferralCreate },
  },
}));
const leadCreate = mock(async (_data: unknown) => ({ id: 'lead-1' }));
const consultationCreate = mock(async (_data: unknown) => ({ id: 'consult-1', status: 'NEW', name: 'Priya Sharma' }));
const enquiryCreate = mock(async (_data: unknown, _touches?: unknown) => ({ id: 'enquiry-1', status: 'NEW', name: 'Priya Sharma' }));
mock.module('@/services/lead.service', () => ({ leadService: { create: leadCreate, list: mock(async () => ({ data: [] })) } }));
mock.module('@/services/consultation.service', () => ({ consultationService: { create: consultationCreate } }));
mock.module('@/lib/whatsapp', () => ({ sendWhatsAppMessage: mock(async () => ({ ok: true })) }));

const NOW = Date.now();
const DAY = 24 * 60 * 60 * 1000;
const site = (path: string, ref: string, at: number) => touchFromVisit(`https://www.shaadishopping.com${path}`, ref, at, 'www.shaadishopping.com');
// Found on Google three days ago, came back today from an Instagram campaign link.
const COOKIE = encodeCookie(
  nextCookie(nextCookie(null, site('/', 'https://www.google.co.in/', NOW - 3 * DAY), NOW - 3 * DAY), site('/venues/patna?utm_source=instagram&utm_campaign=venue_week', '', NOW - 60_000), NOW - 60_000)
);
const PARTNER_COOKIE = encodeCookie(nextCookie(null, site('/?gp=GP-1001', '', NOW - 60_000), NOW - 60_000));

let ip = 1;
function post(path: string, body: unknown, cookie?: string) {
  const headers: Record<string, string> = { 'content-type': 'application/json', 'x-forwarded-for': `10.9.0.${ip++}` };
  if (cookie !== undefined) headers.cookie = `${COOKIE_NAME}=${cookie}`;
  return new NextRequest(`http://localhost${path}`, { method: 'POST', headers, body: JSON.stringify(body) });
}

const LEAD = { phone: '9876543210', whatsapp: true };
const CONSULTATION = { name: 'Priya Sharma', phone: '9876543210', email: 'priya@example.com', city: 'Patna', eventType: 'wedding', weddingDate: '2027-01-01', days: 1, guestCount: 200, foodPreference: 'veg', services: ['venue'], venueType: 'banquet-hall', preferredTime: '10:00', message: '' };
const ENQUIRY = { vendorId: 'some-vendor', vendorName: 'Some Vendor', vendorCategory: 'Venues', name: 'Priya Sharma', phone: '9876543210', city: 'Patna', eventDate: '2027-02-14', eventType: 'wedding' };

type Rows = Array<Record<string, unknown>>;
const nested = (data: unknown): Rows | undefined => (data as { touches?: { create: Rows } }).touches?.create;

async function routes() {
  mock.module('@/services/enquiry.service', () => ({ enquiryService: { create: enquiryCreate } }));
  return {
    lead: (await import('./leads/route')).POST,
    consultation: (await import('./consultations/route')).POST,
    enquiry: (await import('./enquiries/route')).POST,
  };
}

describe('public enquiry routes save where the visit came from', () => {
  test('lead: first touch (search) and last non-direct touch (campaign) saved with the lead', async () => {
    const { lead } = await routes();
    const res = await lead(post('/api/leads', LEAD, COOKIE));
    expect(res.status).toBe(201);
    const rows = nested(leadCreate.mock.calls.at(-1)![0])!;
    expect(rows.map((r) => [r.kind, r.channel])).toEqual([
      ['FIRST', 'ORGANIC_SEARCH'],
      ['LAST_NON_DIRECT', 'CAMPAIGN'],
    ]);
    expect(rows[1]).toMatchObject({ utmCampaign: 'venue_week', landingPath: '/venues/patna' });
  });

  test('consultation and enquiry get the same rows', async () => {
    const { consultation, enquiry } = await routes();
    expect((await consultation(post('/api/consultations', CONSULTATION, COOKIE))).status).toBe(201);
    expect(nested(consultationCreate.mock.calls.at(-1)![0])?.map((r) => r.channel)).toEqual(['ORGANIC_SEARCH', 'CAMPAIGN']);
    expect((await enquiry(post('/api/enquiries', ENQUIRY, COOKIE))).status).toBe(201);
    const touches = enquiryCreate.mock.calls.at(-1)![1] as Rows;
    expect(touches.map((r) => r.channel)).toEqual(['ORGANIC_SEARCH', 'CAMPAIGN']);
  });

  test('no cookie, or a broken one: saved exactly as before, with no touches', async () => {
    const { lead, consultation, enquiry } = await routes();
    for (const cookie of [undefined, 'broken%%cookie', 'e30']) {
      expect((await lead(post('/api/leads', LEAD, cookie))).status).toBe(201);
      expect(leadCreate.mock.calls.at(-1)![0]).toEqual({ phone: '9876543210', whatsapp: true });
      expect((await consultation(post('/api/consultations', CONSULTATION, cookie))).status).toBe(201);
      expect(nested(consultationCreate.mock.calls.at(-1)![0])).toBeUndefined();
      expect((await enquiry(post('/api/enquiries', ENQUIRY, cookie))).status).toBe(201);
      expect(enquiryCreate.mock.calls.at(-1)![1]).toEqual([]);
    }
  });

  test('the response body is the same with and without a cookie', async () => {
    const { lead, consultation, enquiry } = await routes();
    const pairs: Array<[string, (r: NextRequest) => Promise<Response>, unknown]> = [
      ['/api/leads', lead, LEAD],
      ['/api/consultations', consultation, CONSULTATION],
      ['/api/enquiries', enquiry, ENQUIRY],
    ];
    for (const [path, handler, body] of pairs) {
      const without = await (await handler(post(path, body))).json();
      const withCookie = await (await handler(post(path, body, COOKIE))).json();
      expect(withCookie).toEqual(without);
    }
  });

  test('a request body cannot set the source: only the cookie is read', async () => {
    const { lead } = await routes();
    await lead(post('/api/leads', { ...LEAD, touches: { create: [{ kind: 'FIRST', channel: 'PARTNER' }] }, channel: 'PARTNER' }));
    expect(leadCreate.mock.calls.at(-1)![0]).toEqual({ phone: '9876543210', whatsapp: true });
  });

  test('a partner code links the approved partner on the touch, and never creates a referral', async () => {
    const { lead } = await routes();
    partnerReferralCreate.mockClear();
    await lead(post('/api/leads', LEAD, PARTNER_COOKIE));
    const rows = nested(leadCreate.mock.calls.at(-1)![0])!;
    expect(rows[0]).toMatchObject({ kind: 'FIRST', channel: 'PARTNER', partnerCode: 'GP-1001', growthPartnerId: 'partner-1' });
    expect(growthPartnerFindFirst).toHaveBeenCalled();
    expect(partnerReferralCreate).not.toHaveBeenCalled();
  });
});
