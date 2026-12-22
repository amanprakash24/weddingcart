import { describe, expect, test } from 'bun:test';
import { consultationCreateSchema } from '@/app/api/consultations/schema';
import { checkQuickEnquiry, quickEnquiryPayload, type QuickEnquiry } from './quickEnquiry';

const good: QuickEnquiry = { name: ' Asha ', phone: '+91 98765 43210', eventType: 'birthday', date: '2027-02-10', guests: '150', place: 'Danapur', message: 'Lawn if possible' };
const source = { page: '/event-venues-patna', city: 'Patna', service: 'Party / event venue' };

describe('quick enquiry form', () => {
  test('a complete form has no problems', () => {
    expect(checkQuickEnquiry(good, '2026-12-14')).toEqual({});
  });
  test('each missing detail is named', () => {
    const p = checkQuickEnquiry({ ...good, name: ' ', phone: '12345', date: '', guests: '0' }, '2026-12-14');
    expect(Object.keys(p).sort()).toEqual(['date', 'guests', 'name', 'phone']);
  });
  test('a past date is refused', () => {
    expect(checkQuickEnquiry({ ...good, date: '2026-12-01' }, '2026-12-14').date).toContain('today');
  });
  test('the payload passes the consultation route’s own check and says where it came from', () => {
    const body = quickEnquiryPayload(good, source);
    expect(consultationCreateSchema.safeParse(body).success).toBe(true);
    expect(body.phone).toBe('9876543210');
    expect(body.name).toBe('Asha');
    expect(body.eventType).toBe('birthday');
    expect(body.message).toContain('Looking for: Party / event venue');
    expect(body.message).toContain('Place: Danapur');
    expect(body.message).toContain('From the page: /event-venues-patna');
    expect(body.message).toContain('Lawn if possible');
  });
  test('an unknown event kind is sent as other', () => {
    expect(quickEnquiryPayload({ ...good, eventType: 'x' }, source).eventType).toBe('other');
  });
});
