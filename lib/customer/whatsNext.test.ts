import { describe, expect, test } from 'bun:test';
import { daysUntil, functionPlace, groupUpdates, needsYou, unmatchedClaimsToRaise, nextFunction, rsvpSummary, taskSummary, timeRangeWords, timeWords, todayInIndia, whenWords } from './whatsNext';

const fn = (over: Partial<Parameters<typeof functionPlace>[0]> & { id: string; day: string }) => ({
  name: 'Haldi', startTime: null, endTime: null, place: 'ELSEWHERE' as const, spaceName: null, venueName: null, location: '', confirmation: 'CONFIRMED' as const, ...over,
});

describe('nextFunction', () => {
  const today = '2026-12-10';
  test('the earliest from today on, today included, by start time', () => {
    const list = [fn({ id: 'past', day: '2026-12-09' }), fn({ id: 'late', day: '2026-12-10', startTime: '19:00' }), fn({ id: 'early', day: '2026-12-10', startTime: '10:00' }), fn({ id: 'later', day: '2026-12-20' })];
    expect(nextFunction(list, today)?.id).toBe('early');
  });
  test('a function with no time comes after timed ones that day', () => {
    expect(nextFunction([fn({ id: 'none', day: today }), fn({ id: 'timed', day: today, startTime: '20:00' })], today)?.id).toBe('timed');
  });
  test('skips one the venue could not take; null when nothing is ahead', () => {
    expect(nextFunction([fn({ id: 'no', day: '2026-12-11', confirmation: 'NOT_POSSIBLE' }), fn({ id: 'yes', day: '2026-12-12' })], today)?.id).toBe('yes');
    expect(nextFunction([fn({ id: 'past', day: '2026-12-01' })], today)).toBeNull();
  });
});

describe('words', () => {
  test('place: hall and venue, or what was typed, or nothing', () => {
    expect(functionPlace(fn({ id: 'a', day: 'x', place: 'BOOKED_VENUE', spaceName: 'Lawn', venueName: 'City Hall' }))).toBe('Lawn, City Hall');
    expect(functionPlace(fn({ id: 'a', day: 'x', place: 'BOOKED_VENUE', venueName: 'City Hall' }))).toBe('City Hall');
    expect(functionPlace(fn({ id: 'a', day: 'x', location: ' Home, Patna ' }))).toBe('Home, Patna');
    expect(functionPlace(fn({ id: 'a', day: 'x' }))).toBeNull();
  });
  test('times', () => {
    expect(timeWords('18:30')).toBe('6:30 pm');
    expect(timeWords('00:00')).toBe('12 am');
    expect(timeWords('12:05')).toBe('12:05 pm');
    expect(timeRangeWords('10:00', '13:00')).toBe('10 am – 1 pm');
    expect(timeRangeWords(null, '13:00')).toBeNull();
  });
  test('days', () => {
    expect(daysUntil('2026-12-12', '2026-12-10')).toBe(2);
    expect(whenWords('2026-12-10', '2026-12-10')).toBe('Today');
    expect(whenWords('2026-12-11', '2026-12-10')).toBe('Tomorrow');
    expect(whenWords('2027-01-09', '2026-12-10')).toBe('In 30 days');
  });
  test('today is the date in India, not UTC', () => {
    expect(todayInIndia(new Date('2026-12-09T19:00:00Z'))).toBe('2026-12-10'); // 00:30 IST
  });
});

describe('taskSummary', () => {
  const t = (id: string, dueDate: string | null, done = false) => ({ id, title: id, dueDate, ready: true, done });
  test('counts overdue and this week the way the checklist groups them; overdue shown first', () => {
    const s = taskSummary([t('late2', '2026-12-08'), t('late1', '2026-12-01'), t('week', '2026-12-12'), t('later', '2027-01-20'), t('done', '2026-12-01', true), t('undated', null)], '2026-12-10');
    expect(s).toMatchObject({ overdue: 2, thisWeek: 1, done: 1, total: 6 });
    expect(s.first.map((x) => x.id)).toEqual(['late1', 'late2', 'week']);
  });
});

test('rsvpSummary', () => {
  expect(rsvpSummary([{ rsvpStatus: 'ATTENDING' }, { rsvpStatus: 'NOT_ATTENDING' }, { rsvpStatus: 'PENDING' }, { rsvpStatus: 'ATTENDING' }])).toEqual({ invited: 4, coming: 2, declined: 1, waiting: 1, answeredPct: 75 });
  expect(rsvpSummary([]).answeredPct).toBe(0);
});

describe('needsYou', () => {
  const base = { today: '2026-12-10', approvalsOpen: 0, overdueTasks: 0, next: null, rejectedClaims: 0, functions: [], canPlan: true, amountWords: (n: number) => `Rs ${n}`, dayWords: (d: string) => d };
  test('nothing → empty', () => expect(needsYou(base)).toEqual([]));
  test('urgent things first: approvals, a late payment, an unmatched payment, a function that cannot be held; then overdue to-dos', () => {
    const items = needsYou({ ...base, approvalsOpen: 2, overdueTasks: 1, next: { amount: 5000, label: 'x', dueDate: '2026-12-01' }, rejectedClaims: 1, functions: [fn({ id: 'f', day: '2026-12-20', name: 'Sangeet', confirmation: 'NOT_POSSIBLE' })] });
    expect(items.map((i) => i.key)).toEqual(['approvals', 'pay-late', 'claim', 'fn-no', 'tasks']);
    expect(items[1].text).toBe('Rs 5000 was due on 2026-12-01');
    expect(items[3].text).toBe('Sangeet cannot be held as planned — please change it');
  });
  test('a payment due within a week is a reminder, not urgent; further away is not shown', () => {
    expect(needsYou({ ...base, next: { amount: 100, label: 'x', dueDate: '2026-12-10' } })).toEqual([{ key: 'pay-soon', text: 'Rs 100 due today', href: '#payments', urgent: false }]);
    expect(needsYou({ ...base, next: { amount: 100, label: 'x', dueDate: '2026-12-17' } })[0].text).toBe('Rs 100 due by 2026-12-17');
    expect(needsYou({ ...base, next: { amount: 100, label: 'x', dueDate: '2026-12-18' } })).toEqual([]);
    expect(needsYou({ ...base, next: { amount: 100, label: 'x', dueDate: null } })).toEqual([]);
  });
  test('someone who cannot plan is not asked to change functions or tick to-dos', () => {
    expect(needsYou({ ...base, canPlan: false, overdueTasks: 3, functions: [fn({ id: 'f', day: '2026-12-20', confirmation: 'NOT_POSSIBLE' })] })).toEqual([]);
  });
});

describe('unmatchedClaimsToRaise', () => {
  const now = new Date('2026-12-10T12:00:00Z');
  test('only recent refused claims with no payment received since', () => {
    const claims = [
      { status: 'REJECTED', submittedAt: '2026-12-08T10:00:00.000Z' },
      { status: 'REJECTED', submittedAt: '2026-11-01T10:00:00.000Z' }, // too old
      { status: 'PENDING', submittedAt: '2026-12-09T10:00:00.000Z' }, // still being checked
    ];
    expect(unmatchedClaimsToRaise(claims, [], now)).toBe(1);
    expect(unmatchedClaimsToRaise(claims, [{ paidAt: '2026-12-09T08:00:00.000Z' }], now)).toBe(0); // paid after it
    expect(unmatchedClaimsToRaise(claims, [{ paidAt: '2026-12-01T08:00:00.000Z' }], now)).toBe(1); // paid before it
  });
});

test('groupUpdates says the same sentence on the same day once', () => {
  const day = (iso: string) => iso.slice(0, 10);
  const a = (id: string, summary: string, createdAt: string) => ({ id, summary, createdAt });
  const out = groupUpdates([a('1', 'Paid', '2026-12-09T10:00Z'), a('2', 'Paid', '2026-12-09T09:00Z'), a('3', 'Doc', '2026-12-09T08:00Z'), a('4', 'Paid', '2026-12-09T07:00Z'), a('5', 'Paid', '2026-12-01T07:00Z')], day);
  expect(out.map((x) => [x.summary, x.times])).toEqual([['Paid', 2], ['Doc', 1], ['Paid', 1], ['Paid', 1]]);
  expect(groupUpdates(Array.from({ length: 9 }, (_, i) => a(String(i), `s${i}`, '2026-12-09T10:00Z')), day).length).toBe(5);
});
