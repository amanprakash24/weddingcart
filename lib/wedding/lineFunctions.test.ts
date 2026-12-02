/// <reference types="bun-types" />
import { describe, test, expect } from 'bun:test';
import { functionOf, indiaDay, planLineFunctions, LINE_FUNCTIONS } from './lineFunctions';

const d = (day: string) => new Date(`${day}T00:00:00.000Z`);
const weddingDay = d('2026-12-11');

describe('functionOf — only occasions are functions', () => {
  test('standard occasions, any case, become that function', () => {
    expect(functionOf('haldi')).toBe('HALDI');
    expect(functionOf(' Wedding ')).toBe('WEDDING');
    expect(functionOf('Griha Pravesh')).toBe('GRIHA_PRAVESH');
    expect(functionOf('Griha Pravesh (Housewarming)')).toBe('GRIHA_PRAVESH');
  });
  test('a service is never turned into a function', () => {
    for (const service of ['Accommodation', 'Accomodation', 'Catering', 'Food', 'Venue', 'Hall', 'Snacks', 'Decoration']) {
      expect(functionOf(service)).toBeNull();
    }
  });
  test('blank is no function; "Other" is not offered on a line', () => {
    expect(functionOf(null)).toBeNull();
    expect(functionOf('  ')).toBeNull();
    expect(functionOf('Other')).toBeNull();
    expect(LINE_FUNCTIONS).not.toContain('OTHER');
  });
});

describe('planLineFunctions', () => {
  test('services with no function stay outside any function; nothing is created for them', () => {
    const { created, targets } = planLineFunctions(
      [
        { key: 'rooms', functionLabel: null, eventDate: d('2026-12-10') },
        { key: 'food', functionLabel: 'Catering', eventDate: d('2026-12-10') },
        { key: 'hall', functionLabel: '', eventDate: d('2026-12-11') },
      ],
      weddingDay
    );
    expect(created).toEqual([]);
    expect([...targets.values()]).toEqual([null, null, null]);
  });

  test('one function per occasion and day; several services can share it', () => {
    const { created, targets } = planLineFunctions(
      [
        { key: 'a', functionLabel: 'Haldi', eventDate: d('2026-12-10') },
        { key: 'b', functionLabel: 'haldi', eventDate: d('2026-12-10') },
        { key: 'c', functionLabel: 'Wedding', eventDate: null },
        { key: 'd', functionLabel: 'Haldi', eventDate: d('2026-12-11') },
        { key: 'e', functionLabel: 'Accommodation', eventDate: d('2026-12-10') },
      ],
      weddingDay
    );
    expect(created.map((c) => `${c.type}@${indiaDay(c.date)}`)).toEqual(['HALDI@2026-12-10', 'WEDDING@2026-12-11', 'HALDI@2026-12-11']);
    expect(targets.get('a')).toEqual({ newIndex: 0 });
    expect(targets.get('b')).toEqual({ newIndex: 0 });
    expect(targets.get('d')).toEqual({ newIndex: 2 });
    expect(targets.get('e')).toBeNull();
  });

  test('an existing function with the same occasion and day is reused, never duplicated', () => {
    const existing = [{ id: 'ev-haldi', type: 'HALDI', label: null, date: new Date('2026-12-09T18:30:00.000Z') }]; // the 10th in India
    const { created, targets } = planLineFunctions(
      [
        { key: 'a', functionLabel: 'Haldi', eventDate: d('2026-12-10') },
        { key: 'b', functionLabel: 'Haldi', eventDate: d('2026-12-11') },
      ],
      weddingDay,
      existing
    );
    expect(targets.get('a')).toEqual({ existingId: 'ev-haldi' });
    expect(created).toEqual([{ type: 'HALDI', date: d('2026-12-11') }]);
  });
});
