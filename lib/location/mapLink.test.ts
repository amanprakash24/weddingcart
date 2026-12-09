/// <reference types="bun-types" />
import { describe, test, expect } from 'bun:test';
import { checkMapLink, coordsFromMapLink, mapEmbedFrom } from './mapLink';

describe('checkMapLink', () => {
  test('empty means no link', () => {
    expect(checkMapLink('')).toEqual({ ok: true, value: '' });
    expect(checkMapLink('   ')).toEqual({ ok: true, value: '' });
    expect(checkMapLink(undefined)).toEqual({ ok: true, value: '' });
  });
  test.each([
    'https://maps.app.goo.gl/AbCdEf123',
    'https://goo.gl/maps/AbCdEf123',
    'https://www.google.com/maps/place/Some+Hall/@25.6,85.1,17z',
    'https://google.co.in/maps?q=25.61,85.13',
    'https://maps.google.com/?q=Some+Hall',
  ])('a Google Maps link is accepted: %s', (link) => {
    expect(checkMapLink(`  ${link} `).ok).toBe(true);
  });
  test.each([
    'http://maps.app.goo.gl/AbCdEf123',
    'https://evil.example/maps',
    'https://www.google.com/search?q=hall',
    'https://goo.gl/AbCdEf',
    'https://maps.app.goo.gl.evil.example/x',
    'javascript:alert(1)',
    'not a link',
    'https://user:pw@maps.app.goo.gl/x',
  ])('anything else is refused: %s', (link) => {
    expect(checkMapLink(link).ok).toBe(false);
  });
  test('over 500 characters is refused', () => {
    expect(checkMapLink(`https://maps.app.goo.gl/${'a'.repeat(500)}`).ok).toBe(false);
  });
});

describe('coordsFromMapLink and the embedded map', () => {
  test('the place pin wins over the map centre', () => {
    expect(coordsFromMapLink('https://www.google.com/maps/place/X/@25.60,85.10,17z/data=!3m1!4b1!4m6!3m5!3d25.6123!4d85.1456')).toEqual({ lat: 25.6123, lng: 85.1456 });
  });
  test('a centred map or a q= spot', () => {
    expect(coordsFromMapLink('https://www.google.com/maps/@25.61,85.13,15z')).toEqual({ lat: 25.61, lng: 85.13 });
    expect(coordsFromMapLink('https://maps.google.com/?q=25.61,85.13')).toEqual({ lat: 25.61, lng: 85.13 });
  });
  test('a short share link has no spot', () => {
    expect(coordsFromMapLink('https://maps.app.goo.gl/AbCdEf123')).toBeNull();
    expect(coordsFromMapLink('')).toBeNull();
  });
  test('the embed uses the spot when there is one, else the name and address', () => {
    expect(mapEmbedFrom('https://www.google.com/maps/@25.61,85.13,15z', 'Hall, Patna')).toBe('https://maps.google.com/maps?q=25.61%2C85.13&z=16&output=embed');
    expect(mapEmbedFrom('https://maps.app.goo.gl/x', 'Hall, Patna')).toBe('https://maps.google.com/maps?q=Hall%2C%20Patna&z=15&output=embed');
  });
});
