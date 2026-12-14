import { describe, expect, test } from 'bun:test';
import { buildTimeline, byMonth, splitTimeline } from './timeline';

const fn = (id: string, day: string, over: Record<string, unknown> = {}) => ({
  id, day, name: id, type: 'HALDI', label: null, startTime: null, endTime: null, place: 'ELSEWHERE' as const, spaceName: null, venueName: null, location: '', confirmation: 'CONFIRMED' as const, ...over,
});
const step = (key: string, dueDate: string | null, amount: number, paid: number) => ({ key, label: key, amount, paid, remaining: amount - paid, status: 'DUE', dueDate });
const todo = (id: string, dueDate: string | null, done = false) => ({ id, title: id, dueDate, done });
const base = { today: '2026-12-10', functions: [], steps: [], todos: [], displayName: (f: { name: string }) => f.name, amountWords: (n: number) => `Rs ${n}`, plannerWords: 'the venue' };

describe('buildTimeline', () => {
  test('functions, dated payment steps and dated open to-dos, in day order; functions first within a day, then by time', () => {
    const t = buildTimeline({
      ...base,
      functions: [fn('Wedding', '2026-12-15', { startTime: '19:00', endTime: '23:00', location: 'Lawn' }), fn('Haldi', '2026-12-15', { startTime: '10:00' })],
      steps: [step('BOOKING', null, 5000, 5000), step('Instalment 1', '2026-12-12', 20000, 0)],
      todos: [todo('Buy sehra', '2026-12-15'), todo('Undated', null), todo('Done one', '2026-12-11', true)],
    });
    expect(t.map((e) => e.key)).toEqual(['pay-Instalment 1', 'fn-Haldi', 'fn-Wedding', 'todo-Buy sehra']);
    expect(t[2]).toMatchObject({ title: 'Wedding', detail: '7 pm – 11 pm · Lawn', status: null, href: '#functions' });
    expect(t[0]).toMatchObject({ title: 'Instalment 1', detail: 'Rs 20000', status: { words: 'Due', tone: 'wait' }, href: '#payments' });
  });

  test('payment words: paid, part paid, overdue — amounts as the plan gives them', () => {
    const t = buildTimeline({ ...base, steps: [step('A', '2026-12-01', 1000, 1000), step('B', '2026-12-05', 1000, 400), step('C', '2026-12-20', 1000, 0)] });
    expect(t.map((e) => [e.status?.words, e.detail])).toEqual([['Paid', 'Rs 1000'], ['Overdue', 'Rs 1000 · Rs 600 still to pay'], ['Due', 'Rs 1000']]);
  });

  test('function confirmation shows; an overdue to-do is flagged', () => {
    const t = buildTimeline({ ...base, functions: [fn('Sangeet', '2026-12-20', { confirmation: 'WAITING' }), fn('Mehndi', '2026-12-21', { confirmation: 'NOT_POSSIBLE' })], todos: [todo('Late', '2026-12-01')] });
    expect(t.map((e) => e.status)).toEqual([{ words: 'Overdue', tone: 'late' }, { words: 'Waiting for the venue to confirm', tone: 'wait' }, { words: 'Cannot be held as planned', tone: 'late' }]);
  });

  test('no money for those without it: an empty plan gives no payment entries', () => {
    expect(buildTimeline({ ...base, functions: [fn('Haldi', '2026-12-15')] }).some((e) => e.kind === 'payment')).toBe(false);
  });
});

test('splitTimeline: past functions and paid steps are earlier; overdue things stay ahead', () => {
  const t = buildTimeline({ ...base, functions: [fn('Roka', '2026-11-20'), fn('Haldi', '2026-12-15')], steps: [step('Paid', '2026-12-01', 10, 10), step('Late', '2026-12-05', 10, 0)], todos: [todo('Late to-do', '2026-12-02')] });
  const { ahead, earlier } = splitTimeline(t, base.today);
  expect(earlier.map((e) => e.key)).toEqual(['fn-Roka', 'pay-Paid']);
  expect(ahead.map((e) => e.key)).toEqual(['todo-Late to-do', 'pay-Late', 'fn-Haldi']);
});

test('byMonth', () => {
  const t = buildTimeline({ ...base, functions: [fn('A', '2026-12-31'), fn('B', '2027-01-01'), fn('C', '2027-01-05')] });
  expect(byMonth(t).map((g) => [g.month, g.entries.length])).toEqual([['December 2026', 1], ['January 2027', 2]]);
});
