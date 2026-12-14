/// <reference types="bun-types" />
import { expect, test } from 'bun:test';
import { eventWords, GENERAL_PAGE_NAME } from './eventWords';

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
