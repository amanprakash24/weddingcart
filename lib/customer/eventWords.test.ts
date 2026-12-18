/// <reference types="bun-types" />
import { describe, expect, test } from 'bun:test';
import { documentEventWords, eventWords, GENERAL_PAGE_NAME } from './eventWords';

test('a wedding, or a missing or unknown kind, keeps the wedding words', () => {
  for (const k of ['wedding', 'Wedding', null, undefined, '', 'hindu']) {
    expect(eventWords(k)).toEqual({ label: 'Wedding', noun: 'wedding', isWedding: true, pageName: 'My Wedding', dayLabel: 'Wedding day' });
  }
});

test('each kind gets its own words', () => {
  expect(eventWords('birthday')).toEqual({ label: 'Birthday', noun: 'birthday', isWedding: false, pageName: 'My Birthday', dayLabel: 'Birthday' });
  expect(eventWords('engagement').pageName).toBe('My Engagement');
  expect(eventWords('griha_pravesh').label).toBe('Griha Pravesh (Housewarming)');
});

test('kinds without a name of their own are "the event", on My Event', () => {
  expect(eventWords('corporate')).toEqual({ label: 'Corporate event', noun: 'event', isWedding: false, pageName: GENERAL_PAGE_NAME, dayLabel: 'Event day' });
  expect(eventWords('other').pageName).toBe('My Event');
});

describe('documentEventWords — what the customer reads on quotations, the proposal link, receipts and invoices', () => {
  test('the event the customer enquired for', () => {
    expect(documentEventWords('engagement').noun).toBe('engagement');
    expect(documentEventWords('Engagement').label).toBe('Engagement');
    expect(documentEventWords('birthday').noun).toBe('birthday');
    expect(documentEventWords('wedding').noun).toBe('wedding');
    expect(documentEventWords('corporate').label).toBe('Corporate event');
  });
  test('unknown is a neutral "event" — never "wedding"', () => {
    for (const k of [null, undefined, '', '  ', 'xyz']) {
      expect(documentEventWords(k).noun).toBe('event');
      expect(documentEventWords(k).isWedding).toBe(false);
    }
  });
});
