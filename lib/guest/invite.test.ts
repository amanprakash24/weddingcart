import { describe, expect, test } from 'bun:test';
import { inviteMessage, mapLink, overallAnswer, reminderMessage, tallyByFunction, waNumber, whatsappLink } from './invite';

describe('waNumber', () => {
  test('Indian mobiles in the ways people write them', () => {
    expect(waNumber('9876543210')).toBe('919876543210');
    expect(waNumber('98765 43210')).toBe('919876543210');
    expect(waNumber('+91 98765-43210')).toBe('919876543210');
    expect(waNumber('09876543210')).toBe('919876543210');
  });
  test('not usable: empty, landline-like, too short', () => {
    expect(waNumber(null)).toBeNull();
    expect(waNumber('')).toBeNull();
    expect(waNumber('12345')).toBeNull();
    expect(waNumber('5876543210')).toBeNull();
  });
  test('a number abroad with its country code', () => expect(waNumber('+1 415 555 0100')).toBe('14155550100'));
});

test('messages carry the first name, who it is from and the link', () => {
  const m = inviteMessage({ guestName: 'Ramesh Kumar Sharma', from: 'Priya & Rahul', link: 'https://x/rsvp/abc' });
  expect(m.startsWith('Hello Ramesh!')).toBe(true);
  expect(m).toContain('Priya & Rahul');
  expect(m.endsWith('https://x/rsvp/abc')).toBe(true);
  expect(reminderMessage({ guestName: 'Asha', from: null, link: 'L' })).toContain('gentle reminder 🙏');
  expect(whatsappLink('919876543210', 'a b&c')).toBe('https://wa.me/919876543210?text=a%20b%26c');
});

test('tallyByFunction: invited guests only; people include adults and children', () => {
  const ev = [{ id: 'haldi' }, { id: 'wedding' }];
  const g = (rsvpStatus: string, rows: [string, string][], a = 0, c = 0) => ({ rsvpStatus, accompanyingGuests: a, childrenCount: c, functionResponses: rows.map(([id, status]) => ({ status, weddingEvent: { id } })) });
  const t = tallyByFunction(ev, [
    g('ATTENDING', [['haldi', 'ATTENDING'], ['wedding', 'NOT_ATTENDING']], 1, 2), // 4 people at haldi
    g('PENDING', [['wedding', 'PENDING']]), // wedding only
    g('MAYBE', []), // everything, overall answer
  ]);
  expect(t).toEqual([
    { eventId: 'haldi', coming: 1, people: 4, notComing: 0, maybe: 1, waiting: 0 },
    { eventId: 'wedding', coming: 0, people: 0, notComing: 1, maybe: 1, waiting: 1 },
  ]);
});

test('overallAnswer', () => {
  expect(overallAnswer([])).toBe('PENDING');
  expect(overallAnswer(['NOT_ATTENDING', 'ATTENDING'])).toBe('ATTENDING');
  expect(overallAnswer(['NOT_ATTENDING', 'MAYBE'])).toBe('MAYBE');
  expect(overallAnswer(['NOT_ATTENDING', 'NOT_ATTENDING'])).toBe('NOT_ATTENDING');
  expect(overallAnswer(['NOT_ATTENDING', 'PENDING'])).toBe('PENDING');
});

test('mapLink needs a venue or address', () => {
  expect(mapLink({ city: 'Patna' })).toBeNull();
  expect(mapLink({ venueName: 'City Lawn', city: 'Patna' })).toBe('https://www.google.com/maps/search/?api=1&query=City%20Lawn%2C%20Patna');
});
