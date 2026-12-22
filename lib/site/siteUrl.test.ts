import { describe, expect, test } from 'bun:test';
import { DEFAULT_SITE_URL, normaliseSiteUrl } from './siteUrl';

describe('normaliseSiteUrl', () => {
  test('the bare domain (a 301 to www on live) becomes the www address', () => {
    expect(normaliseSiteUrl('https://shaadishopping.com')).toBe('https://www.shaadishopping.com');
    expect(normaliseSiteUrl('https://shaadishopping.com/')).toBe('https://www.shaadishopping.com');
    expect(normaliseSiteUrl('http://shaadishopping.com')).toBe('https://www.shaadishopping.com');
  });
  test('the www address is kept', () => {
    expect(normaliseSiteUrl('https://www.shaadishopping.com/')).toBe('https://www.shaadishopping.com');
  });
  test('missing or broken values fall back to www', () => {
    expect(normaliseSiteUrl(undefined)).toBe(DEFAULT_SITE_URL);
    expect(normaliseSiteUrl('')).toBe(DEFAULT_SITE_URL);
    expect(normaliseSiteUrl('not a url')).toBe(DEFAULT_SITE_URL);
  });
  test('a local address is kept as it is', () => {
    expect(normaliseSiteUrl('http://localhost:3001')).toBe('http://localhost:3001');
  });
});
