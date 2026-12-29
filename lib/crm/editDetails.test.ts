/// <reference types="bun-types" />
import { describe, expect, test } from 'bun:test';
import { changeWords, daysMoved, editLines, readChanges, type LeadDetails } from './editDetails';

const was: LeadDetails = { name: 'Asha', quotationName: null, date: '2027-05-20', guestCount: 300 };
const d = (iso: string) => new Date(`${iso}T00:00:00Z`);

describe('readChanges — only what really changes', () => {
  test('nothing typed or the same values: no change', () => {
    expect(readChanges(was, {})).toEqual({});
    expect(readChanges(was, { name: ' Asha ', quotationName: '', date: '2027-05-20', guestCount: '300' })).toEqual({});
    expect(readChanges(was, { date: '', guestCount: null })).toEqual({}); // an empty box never wipes the lead
  });
  test('names, date and guests', () => {
    expect(readChanges(was, { quotationName: ' Ram   Prasad ', date: '2027-05-22', guestCount: '250' })).toEqual({ quotationName: 'Ram Prasad', date: '2027-05-22', guestCount: 250 });
    expect(readChanges({ ...was, quotationName: 'Ram Prasad' }, { quotationName: null })).toEqual({ quotationName: null });
  });
  test('refuses what cannot be right', () => {
    for (const bad of [{ name: '' }, { name: 5 }, { quotationName: 'R' }, { name: 'x'.repeat(121) }, { date: '2027-02-31' }, { date: 'May' }, { guestCount: 0 }, { guestCount: 2.5 }, { guestCount: 'many' }]) {
      expect(() => readChanges(was, bad)).toThrow();
    }
  });
});

describe('daysMoved and editLines', () => {
  const lines = [
    { id: 'a', quantity: 300, eventDate: d('2027-05-20') },
    { id: 'b', quantity: 100, eventDate: d('2027-05-19') },
    { id: 'c', quantity: 1, eventDate: null },
  ];
  test('every dated line moves by the same days; undated ones stay undated', () => {
    expect(daysMoved('2027-05-20', '2027-06-02')).toBe(13);
    expect(editLines(lines, 13, [], null)!.map((l) => l.eventDate?.toISOString().slice(0, 10) ?? null)).toEqual(['2027-06-02', '2027-06-01', null]);
  });
  test('an unclear old date moves nothing', () => {
    expect(daysMoved('Feb 2027', '2027-02-10')).toBeNull();
    expect(daysMoved('2027-05-20', undefined)).toBeNull();
  });
  test('only the chosen lines take the guest count; no change → null', () => {
    expect(editLines(lines, null, ['a'], 250)!.map((l) => l.quantity)).toEqual([250, 100, 1]);
    expect(editLines(lines, null, ['a'], 300)).toBeNull();
    expect(editLines(lines, null, [], 250)).toBeNull();
    expect(() => editLines(lines, null, ['gone'], 250)).toThrow('reload');
    expect(() => editLines(lines, null, ['a'], null)).toThrow();
  });
});

test('the timeline says what changed', () => {
  expect(changeWords(was, { quotationName: 'Ram Prasad', date: '2027-05-22', guestCount: 250 })).toEqual(['Quotation in the name of: Asha → Ram Prasad', 'Event date: 2027-05-20 → 2027-05-22', 'Guests: 300 → 250']);
});
