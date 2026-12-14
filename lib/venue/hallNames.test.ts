/// <reference types="bun-types" />
import { describe, expect, test } from 'bun:test';
import { bookedAs, hallLabel, nameAt } from './hallNames';
import { proposeVenue } from './conversion';

const t = (s: string) => new Date(`2026-12-0${s}T00:00:00Z`);
const history = [
  { spaceId: 'h', name: 'A', validFrom: t('1') },
  { spaceId: 'h', name: 'B', validFrom: t('3') },
  { spaceId: 'h', name: 'C', validFrom: t('5') },
  { spaceId: 'x', name: 'Other', validFrom: t('1') },
];

describe('hall names by date (decision 9)', () => {
  test('the name in effect when the date was reserved', () => {
    expect(nameAt(history, 'h', t('2'))).toBe('A');
    expect(nameAt(history, 'h', t('3'))).toBe('B');
    expect(nameAt(history, 'h', t('9'))).toBe('C');
    expect(nameAt(history, 'nope', t('9'))).toBeNull();
  });
  test('"booked as" only when it differs from today', () => {
    expect(bookedAs(history, 'h', t('2'), 'C')).toBe('A');
    expect(bookedAs(history, 'h', t('6'), 'C')).toBeNull();
    expect(hallLabel('C', 'A')).toBe('C (booked as A)');
    expect(hallLabel('C', null)).toBe('C');
    expect(hallLabel('C', 'C')).toBe('C');
  });
});

describe('existing venue proposal (PR 5b)', () => {
  test('existing halls first under their own names; capacities only from the text; rooms counted from a line; no price ever', () => {
    const p = proposeVenue({
      features: ['Royal Hall Capacity: 300 Seated / 450 Max', 'Garden Lawn Capacity: 500 Seated / 1,200 Max', '5 Complimentary Rooms with Events', 'Valet parking'],
      guestCapacity: 1200,
      halls: [{ name: 'Royal Hall', capacity: 450, active: true }, { name: 'Old Hall', capacity: null, active: false }],
    });
    expect(p.spaces?.map((s) => [s.name, s.kind, s.seatedCapacity, s.floatingCapacity])).toEqual([
      ['Royal Hall', 'HALL', 300, 450],
      ['Garden Lawn', 'LAWN', 500, 1200],
    ]);
    expect(p.rooms).toEqual([{ name: 'Guest rooms', count: 5, audience: 'WEDDING_GUESTS', complimentary: true }]);
    expect(JSON.stringify(p)).not.toContain('priceFrom');
    expect(p.notes.join(' ')).toContain('Complimentary Rooms');
  });
  test('nothing named: one "Main hall" with the listing capacity, flagged for the team', () => {
    const p = proposeVenue({ features: ['AC', 'Parking'], guestCapacity: 800, halls: [] });
    expect(p.spaces).toEqual([{ name: 'Main hall', kind: 'HALL', seatedCapacity: null, floatingCapacity: 800 }]);
    expect(p.notes[0]).toContain('Main hall');
  });
});
