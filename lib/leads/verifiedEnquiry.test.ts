import { describe, expect, test } from 'bun:test';
import { adSource, checkDateCheck, dateCheckAlert, dateCheckMessage, mobileDigits, type DateCheck } from './verifiedEnquiry';

const ok: DateCheck = { name: 'Test Family', phone: '98765 43210', eventType: 'wedding', date: '2027-02-10', guests: '300', budget: '5-10L', message: '' };

describe('mobileDigits', () => {
  test('accepts 10 digits with +91, 0, spaces or dashes', () => {
    expect(mobileDigits('+91 98765-43210')).toBe('9876543210');
    expect(mobileDigits('09876543210')).toBe('9876543210');
    expect(mobileDigits('919876543210')).toBe('9876543210');
  });
  test('refuses numbers that cannot be an Indian mobile', () => {
    expect(mobileDigits('1234567890')).toBeNull(); // starts with 1
    expect(mobileDigits('98765')).toBeNull();
    expect(mobileDigits('')).toBeNull();
  });
});

describe('checkDateCheck', () => {
  test('a full form passes', () => {
    expect(checkDateCheck(ok, '2026-12-26')).toEqual({});
  });
  test('names each missing or wrong field', () => {
    const p = checkDateCheck({ ...ok, name: ' ', phone: '123', date: '', guests: '2' }, '2026-12-26');
    expect(Object.keys(p).sort()).toEqual(['date', 'guests', 'name', 'phone']);
  });
  test('a past date is refused', () => {
    expect(checkDateCheck({ ...ok, date: '2026-12-01' }, '2026-12-26').date).toBeDefined();
  });
  test('guests must be a whole number in range', () => {
    expect(checkDateCheck({ ...ok, guests: '250.5' }, '2026-12-26').guests).toBeDefined();
    expect(checkDateCheck({ ...ok, guests: '20000' }, '2026-12-26').guests).toBeDefined();
  });
});

describe('adSource', () => {
  test('names known sources and keeps a clean campaign', () => {
    expect(adSource('instagram', 'jan-dates')).toBe('Instagram ad · jan-dates');
    expect(adSource('IG', null)).toBe('Instagram ad');
    expect(adSource('google', 'lawn_patna')).toBe('Google ad · lawn_patna');
  });
  test('no source = Website; unknown source = Other link', () => {
    expect(adSource(null, null)).toBe('Website');
    expect(adSource('<script>', null)).toBe('Other link');
  });
  test('campaign text is cleaned and shortened', () => {
    expect(adSource('fb', 'a b<c>d'.repeat(20))).toBe(`Facebook ad · ${'abcd'.repeat(10)}`);
  });
});

describe('message and alert', () => {
  test('the message says the mobile was confirmed and where it came from', () => {
    const m = dateCheckMessage({ budget: '5-10L', message: ' Need lawn ' }, 'Instagram ad');
    expect(m).toContain('Mobile confirmed with a WhatsApp code');
    expect(m).toContain('Came from: Instagram ad');
    expect(m).toContain('Budget: ₹5–10 lakh');
    expect(m).toContain('Note: Need lawn');
  });
  test('the alert names the venue, the date and the source', () => {
    const a = dateCheckAlert({ venueName: 'Test Venue', name: 'Test Family', phone: '9876543210', eventType: 'engagement', date: '2027-02-10', guests: 300, budget: '', source: 'Instagram ad' });
    expect(a).toContain('Test Venue');
    expect(a).toContain('10 February 2027');
    expect(a).toContain('Engagement');
    expect(a).toContain('Not sure yet');
    expect(a).toContain('Instagram ad');
  });
});
