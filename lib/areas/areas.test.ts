/// <reference types="bun-types" />
import { describe, test, expect } from 'bun:test';
import { checkAreaChoice, checkAreaName, cityKey, cleanAliases, exactArea, searchAreas, slugify, tidyName, type AreaLike } from './areas';

const A = (name: string, aliases: string[] = [], status: AreaLike['status'] = 'ACTIVE'): AreaLike => ({ id: slugify(name), name, slug: slugify(name), aliases, status });
const PATNA = [A('Bailey Road'), A('Boring Road'), A('Danapur'), A('Kankarbagh'), A('Saguna Mor'), A('Rukanpura', ['Rukunpura']), A('Raja Bazar'), A('Digha')];
const names = (xs: AreaLike[]) => xs.map((x) => x.name);

describe('keys and names', () => {
  test('a city is one key however it is written', () => {
    expect(cityKey('Patna')).toBe('patna');
    expect(cityKey('  PATNA ')).toBe('patna');
    expect(cityKey('New Delhi')).toBe('new-delhi');
    expect(cityKey(null)).toBe('');
  });
  test('slugs', () => {
    expect(slugify('Saguna Mor')).toBe('saguna-mor');
    expect(slugify('Rajeev Nagar / Mica Colony')).toBe('rajeev-nagar-mica-colony');
    expect(slugify('  --  ')).toBe('');
  });
  test('names are tidied the way people write them', () => {
    expect(tidyName('  saguna   mor ')).toBe('Saguna Mor');
    expect(tidyName('ashiana-digha road')).toBe('Ashiana-Digha Road');
  });
  test.each(['', ' ', 'a', '12', 'x'.repeat(61), 'https://maps.app.goo.gl/x', 'www.hall.com', 'me@hall.com', 'Call 9876543210'])('refused: %p', (n) => {
    expect(checkAreaName(n).ok).toBe(false);
  });
  test('accepted names come back tidied', () => {
    expect(checkAreaName(' rukanpura ')).toEqual({ ok: true, value: 'Rukanpura' });
    expect(checkAreaName('Sector 7')).toEqual({ ok: true, value: 'Sector 7' });
    expect(checkAreaName(42).ok).toBe(false);
  });
  test('other spellings: tidied, no repeats, not the name itself', () => {
    expect(cleanAliases([' rukunpura', 'Rukunpura', 'RUKANPURA', '', 7], 'Rukanpura')).toEqual({ ok: true, value: ['Rukunpura'] });
    expect(cleanAliases(undefined, 'X y')).toEqual({ ok: true, value: [] });
    expect(cleanAliases('Rukunpura', 'Rukanpura').ok).toBe(false);
    expect(cleanAliases(['https://x.y'], 'Rukanpura').ok).toBe(false);
    expect(cleanAliases(Array.from({ length: 21 }, (_, i) => `Place ${String.fromCharCode(97 + i)}`), 'Rukanpura').ok).toBe(false);
  });
});

describe('finding an area', () => {
  test('the exact area: by name or other spelling, ignoring case, spaces and dashes', () => {
    expect(exactArea('saguna-mor', PATNA)?.name).toBe('Saguna Mor');
    expect(exactArea('SagunaMor', PATNA)?.name).toBe('Saguna Mor');
    expect(exactArea('rukunpura', PATNA)?.name).toBe('Rukanpura');
    expect(exactArea('Patliputra', PATNA)).toBeNull();
    expect(exactArea('  ', PATNA)).toBeNull();
  });
  test('typing the start finds it', () => {
    expect(names(searchAreas('rukan', PATNA))).toEqual(['Rukanpura']);
    expect(names(searchAreas('b', PATNA))).toEqual(['Bailey Road', 'Boring Road']);
  });
  test('the other spelling finds it, and so does a typing slip', () => {
    expect(names(searchAreas('rukun', PATNA))).toEqual(['Rukanpura']);
    expect(names(searchAreas('Rukanpur a', PATNA))).toEqual(['Rukanpura']);
    expect(names(searchAreas('Kankarbag', PATNA))).toEqual(['Kankarbagh']);
    expect(names(searchAreas('Danapor', PATNA))).toEqual(['Danapur']);
  });
  test('exact first, then starts-with, then contains', () => {
    const list = [A('Road'), A('Boring Road'), A('Roadside Colony')];
    expect(names(searchAreas('road', list))).toEqual(['Road', 'Roadside Colony', 'Boring Road']);
  });
  test('short names need to match exactly: one letter changes the place', () => {
    expect(names(searchAreas('Digi', PATNA))).toEqual([]);
  });
  test('nothing typed: the list in order; merged areas are never offered', () => {
    const list = [A('Zeta Nagar'), A('Alpha Nagar'), A('Old Name', [], 'MERGED')];
    expect(names(searchAreas('', list))).toEqual(['Alpha Nagar', 'Zeta Nagar']);
    expect(names(searchAreas('old', list))).toEqual([]);
  });
  test('the limit', () => {
    expect(searchAreas('', PATNA, 3)).toHaveLength(3);
  });
});

describe('what a form sends', () => {
  const id = '3f2b1c9e-1a2b-4c3d-8e9f-0a1b2c3d4e5f';
  test('a picked area wins over anything typed', () => {
    expect(checkAreaChoice({ areaId: id, areaSuggestion: 'Whatever' })).toEqual({ ok: true, value: { areaId: id, suggestion: '' } });
  });
  test('a typed name becomes a suggestion, tidied', () => {
    expect(checkAreaChoice({ areaSuggestion: ' new   colony ' })).toEqual({ ok: true, value: { areaId: null, suggestion: 'New Colony' } });
  });
  test('nothing given = no area', () => {
    expect(checkAreaChoice({})).toEqual({ ok: true, value: { areaId: null, suggestion: '' } });
    expect(checkAreaChoice({ areaId: '', areaSuggestion: '  ' })).toEqual({ ok: true, value: { areaId: null, suggestion: '' } });
  });
  test('refused: a broken id, a bad name', () => {
    expect(checkAreaChoice({ areaId: 'not-an-id' }).ok).toBe(false);
    expect(checkAreaChoice({ areaSuggestion: 'https://x.y' }).ok).toBe(false);
  });
});
