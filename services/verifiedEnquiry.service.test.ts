import { describe, expect, test } from 'bun:test';
import { createVerifiedEnquiryService, type VerifiedEnquiryDeps } from './verifiedEnquiry.service';

function setup(over: Partial<VerifiedEnquiryDeps> = {}) {
  const calls = { saved: [] as unknown[], handedOff: [] as string[], alerts: [] as string[], attempts: [] as [string, boolean][], verified: [] as [string, string][] };
  const deps: VerifiedEnquiryDeps = {
    today: () => '2026-12-26',
    findVenue: async (slug) => (slug === 'test-venue' ? { slug, name: 'Test Venue', city: 'Patna' } : null),
    isLocked: async () => false,
    verifyCode: async (phone, code) => { calls.verified.push([phone, code]); return code === '123456'; },
    recordAttempt: async (phone, ok) => { calls.attempts.push([phone, ok]); },
    saveEnquiry: async (data) => { calls.saved.push(data); return { id: 'enq-1' }; },
    handOff: async (id) => { calls.handedOff.push(id); },
    alertTeam: async (text) => { calls.alerts.push(text); },
    ...over,
  };
  return { svc: createVerifiedEnquiryService(deps), calls };
}

const body = { venueSlug: 'test-venue', name: 'Test Family', phone: '+91 98765 43210', code: '123456', eventType: 'wedding', date: '2027-02-10', guests: '300', budget: '5-10L', utmSource: 'instagram', utmCampaign: 'jan' };

describe('verified enquiry', () => {
  test('the right code saves one enquiry, hands it to the venue and alerts the team', async () => {
    const { svc, calls } = setup();
    expect(await svc.submit(body)).toEqual({ ok: true, enquiryId: 'enq-1' });
    expect(calls.verified).toEqual([['9876543210', '123456']]);
    expect(calls.attempts).toEqual([['9876543210', true]]);
    expect(calls.saved).toHaveLength(1);
    const saved = calls.saved[0] as Record<string, string>;
    expect(saved.vendorId).toBe('test-venue');
    expect(saved.phone).toBe('9876543210');
    expect(saved.eventType).toBe('Wedding');
    expect(saved.guestCount).toBe('300');
    expect(saved.message).toContain('Instagram ad · jan');
    expect(calls.handedOff).toEqual(['enq-1']);
    expect(calls.alerts[0]).toContain('Test Venue');
  });

  test('a wrong code saves nothing and counts as a failed attempt', async () => {
    const { svc, calls } = setup();
    const r = await svc.submit({ ...body, code: '000000' });
    expect(r).toMatchObject({ ok: false, status: 400 });
    expect(calls.saved).toHaveLength(0);
    expect(calls.alerts).toHaveLength(0);
    expect(calls.attempts).toEqual([['9876543210', false]]);
  });

  test('a locked mobile is refused before the code is checked', async () => {
    const { svc, calls } = setup({ isLocked: async () => true });
    expect(await svc.submit(body)).toMatchObject({ ok: false, status: 429 });
    expect(calls.verified).toHaveLength(0);
    expect(calls.saved).toHaveLength(0);
  });

  test('a missing or badly shaped code is refused without using up a real one', async () => {
    const { svc, calls } = setup();
    expect(await svc.submit({ ...body, code: '12ab' })).toMatchObject({ ok: false, status: 400 });
    expect(await svc.submit({ ...body, code: undefined })).toMatchObject({ ok: false, status: 400 });
    expect(calls.verified).toHaveLength(0);
  });

  test('an unknown or unpublished venue is refused before the code is used', async () => {
    const { svc, calls } = setup();
    expect(await svc.submit({ ...body, venueSlug: 'nope' })).toMatchObject({ ok: false, status: 404 });
    expect(calls.verified).toHaveLength(0);
  });

  test('bad details are refused before the code is used', async () => {
    const { svc, calls } = setup();
    expect(await svc.submit({ ...body, phone: '12345' })).toMatchObject({ ok: false, status: 400 });
    expect(await svc.submit({ ...body, date: '2026-01-01' })).toMatchObject({ ok: false, status: 400 });
    expect(await svc.submit({ ...body, guests: 'lots' })).toMatchObject({ ok: false, status: 400 });
    expect(calls.verified).toHaveLength(0);
  });

  test('an unknown event type or budget is stored as Other / not sure, never as typed', async () => {
    const { svc, calls } = setup();
    await svc.submit({ ...body, eventType: '<b>x</b>', budget: 'free!!' });
    const saved = calls.saved[0] as Record<string, string>;
    expect(saved.eventType).toBe('Other event');
    expect(saved.message).toContain('Budget: Not sure yet');
  });

  test('a failed team alert does not fail the enquiry', async () => {
    const { svc } = setup({ alertTeam: async () => { throw new Error('WhatsApp down'); } });
    expect(await svc.submit(body)).toEqual({ ok: true, enquiryId: 'enq-1' });
  });
});
