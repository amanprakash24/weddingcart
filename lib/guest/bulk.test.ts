import { describe, expect, test } from 'bun:test';
import { fromContacts, parseLine, parsePasted, toRows } from './bulk';

describe('parseLine', () => {
  test('the ways people write a guest', () => {
    expect(parseLine('Ramesh Sharma 9876543210')).toEqual({ name: 'Ramesh Sharma', phone: '9876543210' });
    expect(parseLine('1. Ramesh Sharma - 98765 43210')).toEqual({ name: 'Ramesh Sharma', phone: '98765 43210' });
    expect(parseLine('Asha Verma, +91 98765-43210')).toEqual({ name: 'Asha Verma', phone: '+91 98765-43210' });
    expect(parseLine('98765 43210 Sunita Devi')).toEqual({ name: 'Sunita Devi', phone: '98765 43210' });
    expect(parseLine('Mama ji (Patna)')).toEqual({ name: 'Mama ji (Patna)', phone: null });
    expect(parseLine('Ramesh\t9876543210')).toEqual({ name: 'Ramesh', phone: '9876543210' });
  });
  test('lines that are not a guest', () => {
    expect(parseLine('   ')).toMatchObject({ reason: 'empty' });
    expect(parseLine('9876543210')).toMatchObject({ reason: 'no name' });
    expect(parseLine('---')).toMatchObject({ reason: 'no name or number' });
  });
  test('a short number stays part of the name, not a phone', () => {
    expect(parseLine('Flat 302 Sharma')).toEqual({ name: 'Flat 302 Sharma', phone: null });
  });
});

test('parsePasted: rows, skipped lines with a reason, blank lines ignored', () => {
  const { rows, skipped } = parsePasted('Ramesh 9876543210\n\n9876500000\nAsha', []);
  expect(rows.map((r) => [r.name, r.phone])).toEqual([['Ramesh', '9876543210'], ['Asha', null]]);
  expect(skipped).toEqual([{ line: '9876500000', reason: 'no name' }]);
});

test('duplicates: same mobile in any format, or the same name without a number', () => {
  const rows = toRows(
    [{ name: 'Ramesh', phone: '+91 98765 43210' }, { name: 'R. Sharma', phone: '9876543210' }, { name: 'asha', phone: null }, { name: 'New One', phone: '9000000001' }, { name: 'New One', phone: '09000000001' }],
    [{ name: 'Ramesh Sharma', phone: '9876543210' }, { name: 'Asha', phone: null }],
  );
  expect(rows.map((r) => r.duplicate)).toEqual(['list', 'list', 'list', null, 'batch']);
});

test('fromContacts: first name and number; a contact with only a number uses it as the name', () => {
  expect(fromContacts([{ name: ['Asha Verma'], tel: ['+91 98765 43210', '0612 222'] }, { name: [], tel: ['9000000001'] }, { name: [''], tel: [] }])).toEqual([
    { name: 'Asha Verma', phone: '+91 98765 43210' },
    { name: '9000000001', phone: '9000000001' },
  ]);
});
