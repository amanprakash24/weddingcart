/// <reference types="bun-types" />
import { expect, test } from 'bun:test';
import { eventDisplayName, eventPeopleNames, eventPeopleWords } from './eventNames';

test('the event’s own people come first; the enquiry person only until they are filled in', () => {
  expect(eventDisplayName({ brideName: 'Priya', groomName: 'Rahul' }, 'Ravi', 'Client')).toBe('Priya & Rahul');
  expect(eventDisplayName({ brideName: '  ', groomName: 'Rahul ' }, 'Ravi', 'Client')).toBe('Rahul');
  expect(eventDisplayName(null, 'Ravi', 'Client')).toBe('Ravi');
  expect(eventDisplayName({ brideName: null, groomName: null }, ' ', 'Client')).toBe('Client');
  expect(eventDisplayName(undefined, null)).toBeNull();
  expect(eventPeopleNames({ brideName: '', groomName: '' })).toBeNull();
});

test('the people are asked for in the event’s own words', () => {
  expect(eventPeopleWords('engagement')).toMatchObject({ heading: 'Whose engagement is it?', first: 'Bride-to-be', second: 'Groom-to-be' });
  expect(eventPeopleWords(null)).toMatchObject({ first: 'Bride', second: 'Groom' });
  expect(eventPeopleWords('birthday')).toMatchObject({ first: 'Birthday person', secondOptional: true });
});
