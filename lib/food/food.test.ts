/// <reference types="bun-types" />
import { describe, expect, test } from 'bun:test';
import { isNonVeg, parseMenu, titleAndCount } from './menuScript';
import { STANDARD_MENU } from './standardMenu';
import { checkFoodMenu, cleanPicks, foodStage, lastDateOf, missing, offered, opensOn, teamToDo } from './foodMenu';

describe('reading a pasted menu', () => {
  test('the form script: courses, counts, dishes, included; the customer questions are not food', () => {
    const m = parseMenu(`function f() { const form = FormApp.create(
      'Test Venue – Food' ); // a comment 'with quotes'
      form.addTextItem().setTitle('Mobile Number');
      form.addMultipleChoiceItem().setTitle('Expected Number of Guests').setChoiceValues(['Up to 100', '100–200']).setRequired(true);
      function addCheckboxQuestion(title, options, count) { item.setTitle(title).setChoiceValues(options); }
      addCheckboxQuestion('Starters – Select 3 dishes', ['Paneer Ball', "Veg. Ball", 'Nest Roll', 'Nest Roll'], 3);
      addSingleQuestion('Dal – Select 1 dish', ['Dal Makhani', 'Chana Dal',]);
      form.addSectionHeaderItem().setTitle('Included in the Menu').setHelpText('Coffee – Included\\n' + 'Ice Cream – 1 variety included'); }`);
    expect(m).toEqual({ name: 'Test Venue', sections: [{ title: 'Starters', choose: 3, dishes: ['Paneer Ball', 'Veg. Ball', 'Nest Roll'] }, { title: 'Dal', choose: 1, dishes: ['Dal Makhani', 'Chana Dal'] }], included: ['Coffee', 'Ice Cream (1 variety)'] });
  });
  test('a printed card: words for numbers, and Veg / Non Veg under one heading', () => {
    const m = parseMenu('Moving Snacks\nVeg - Choose any One\nPaneer Ball\nVeg. Ball\nNon Veg— Choose any One\nFish Finger\n\nHi-Tea\nChoose any Three\nGol Gappa\n2. Papdi Chat\nNon Veg.\nChoose any Two\nChicken Curry\nIncluded: Green Salad, Papad');
    expect(m.sections.map((s) => [s.title, s.choose, s.dishes.length])).toEqual([['Moving Snacks (Veg)', 1, 2], ['Moving Snacks (Non Veg)', 1, 1], ['Hi-Tea', 3, 2], ['Non Veg.', 2, 1]]);
    expect(m.included).toEqual(['Green Salad', 'Papad']);
    expect(m.sections.map((s) => isNonVeg(s.title))).toEqual([false, true, false, true]);
  });
  test('rubbish finds nothing', () => {
    for (const s of ['', 'hello', '((((', "f('", '[[["a"', 'alert("x")[']) expect(parseMenu(s).sections).toEqual([]);
    expect(titleAndCount('Starters - 3')).toEqual({ title: 'Starters', choose: 3 });
  });
});

describe('when the client can choose', () => {
  const menu = { status: 'CHOOSING' as const, openedEarly: false, lastDaysBefore: 10 };
  const on = (today: string, x: Partial<Parameters<typeof foodStage>[0]> = {}) => foodStage({ booked: true, today, eventDay: '2027-02-10', menu, ...x });
  test('needs both the 25% and the last month', () => {
    expect(opensOn('2027-02-10')).toBe('2027-01-10');
    expect(opensOn('2027-03-31')).toBe('2027-02-28');
    expect(on('2027-01-09')).toBe('NOT_YET');
    expect(on('2027-01-10')).toBe('OPEN');
    expect(on('2027-01-20', { booked: false })).toBe('NOT_CONFIRMED');
    expect(on('2026-12-01', { menu: { ...menu, openedEarly: true } })).toBe('OPEN');
    expect(on('2026-12-01', { booked: false, menu: { ...menu, openedEarly: true } })).toBe('NOT_CONFIRMED');
  });
  test('last date, a change asked later, no numbers, and after the event', () => {
    expect(lastDateOf('2027-02-10')).toBe('2027-01-31');
    expect(on('2027-01-31')).toBe('OPEN');
    expect(on('2027-02-01')).toBe('LATE');
    expect(on('2027-02-01', { menu: { ...menu, status: 'CHANGES_ASKED' } })).toBe('OPEN');
    expect(on('2027-01-20', { menu: null })).toBe('PREPARING');
    expect(on('2027-01-20', { menu: { ...menu, ready: false } })).toBe('PREPARING');
    expect(on('2027-02-11')).toBe('OVER');
    expect(on('2027-02-11', { menu: { ...menu, status: 'CONFIRMED' } })).toBe('CONFIRMED');
  });
});

test('choices: only real dishes, never above the limit; a course at 0 is not asked for', () => {
  const sections = [{ title: 'Starters', choose: 2, dishes: ['A', 'B', 'C'] }, { title: 'Fish', choose: 0, dishes: ['F'] }];
  const p = cleanPicks(sections, { Starters: ['C', 'B', 'A', 'Hacked'], Fish: ['F'], Other: ['x'] });
  expect(p).toEqual({ Starters: ['A', 'B'], Fish: [] });
  expect(missing(offered(sections), p)).toEqual([]);
  expect(missing(offered(sections), {})).toEqual([{ title: 'Starters', left: 2 }]);
});

test('the team’s menu is checked', () => {
  const ok = { name: ' V ', sections: [{ title: 'Dal', choose: 1, dishes: ['A', 'a', ' '] }] };
  expect(checkFoodMenu(ok)).toEqual({ ok: true, value: { name: 'V', sections: [{ title: 'Dal', choose: 1, dishes: ['A'] }], included: [] } });
  for (const bad of [null, { ...ok, name: '' }, { ...ok, sections: [] }, { ...ok, sections: [{ title: 'Dal', choose: 2, dishes: ['A'] }] }, { ...ok, sections: [{ title: 'Dal', choose: -1, dishes: ['A'] }] }, { ...ok, sections: [ok.sections[0], { title: 'dal', choose: 0, dishes: ['B'] }] }]) expect(checkFoodMenu(bad).ok).toBe(false);
});

test('what the team is told', () => {
  const x = { stage: 'OPEN' as const, today: '2027-01-20', lastDate: '2027-01-31', opens: '2027-01-10', hasMenu: true, ready: true, changeRequest: null };
  expect(teamToDo(x)).toBeNull();
  expect(teamToDo({ ...x, today: '2027-01-29' })?.text).toContain('Last date is close');
  expect(teamToDo({ ...x, stage: 'PREPARING', hasMenu: false })?.text).toBe('Add the food menu');
  expect(teamToDo({ ...x, stage: 'NOT_YET', opens: '2027-03-01', hasMenu: false })).toBeNull();
  expect(teamToDo({ ...x, stage: 'CONFIRMED', changeRequest: 'less oil' })?.urgent).toBe(true);
});

test('the standard menu: all of the card, no numbers of its own', () => {
  expect(STANDARD_MENU.sections.length).toBe(15);
  expect(STANDARD_MENU.sections.reduce((n, x) => n + x.dishes.length, 0)).toBe(162);
  expect(STANDARD_MENU.sections.every((x) => x.choose === 0)).toBe(true);
  expect(checkFoodMenu(STANDARD_MENU).ok).toBe(true);
});
