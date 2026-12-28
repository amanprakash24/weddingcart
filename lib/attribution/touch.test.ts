/// <reference types="bun-types" />
import { describe, expect, test } from 'bun:test';
import {
  channelFor,
  encodeCookie,
  isDirect,
  LIMITS,
  MAX_AGE_MS,
  MAX_COOKIE_BYTES,
  maxAgeSeconds,
  nextCookie,
  parseCookie,
  touchFromVisit,
  trimCookie,
  type SourceCookie,
  type Touch,
} from './touch';

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 28, 6, 0, 0);
const SITE = 'https://www.shaadishopping.com';
const visit = (path: string, referrer = '', now = NOW) => touchFromVisit(`${SITE}${path}`, referrer, now, 'www.shaadishopping.com');
const b64 = (o: unknown) => btoa(JSON.stringify(o)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

describe('reading a visit', () => {
  test('tags, click id and partner code are read; the query never reaches the path', () => {
    const t = visit('/venues/patna?utm_source=Instagram&utm_medium=social&utm_campaign=Venue Week&utm_content=reel_1&gclid=abc&gp=gp-1001');
    expect(t).toEqual({ t: NOW, p: '/venues/patna', s: 'instagram', m: 'social', c: 'venue_week', n: 'reel_1', g: 1, gp: 'GP-1001' });
  });

  test('our own pages are never an outside referrer; another site is', () => {
    expect(visit('/', 'https://www.shaadishopping.com/blog').r).toBeUndefined();
    expect(visit('/', 'https://shaadishopping.com/').r).toBeUndefined();
    expect(visit('/', 'https://www.google.co.in/').r).toBe('www.google.co.in');
  });

  test('values that are too long or carry odd characters are cut or dropped', () => {
    const t = visit(`/x?utm_source=${'a'.repeat(200)}&utm_campaign=<script>&gp=GP-12x`);
    expect(t.s).toHaveLength(LIMITS.utm);
    expect(t.c).toBeUndefined();
    expect(t.gp).toBeUndefined();
    expect(visit(`/${'p'.repeat(300)}`).p).toHaveLength(LIMITS.path);
  });
});

describe('channels (server rules, first match wins)', () => {
  const t = (x: Partial<Touch>): Touch => ({ t: NOW, ...x });
  test('order: partner > campaign > social > search > referral > direct', () => {
    expect(channelFor(t({ gp: 'GP-1001', c: 'x', r: 'instagram.com' }), true)).toBe('PARTNER');
    expect(channelFor(t({ gp: 'GP-1001', c: 'x' }), false)).toBe('CAMPAIGN'); // a code nobody approved holds counts for nothing
    expect(channelFor(t({ c: 'diwali', s: 'instagram' }), false)).toBe('CAMPAIGN');
    expect(channelFor(t({ g: 1, r: 'www.google.com' }), false)).toBe('CAMPAIGN'); // a paid Google click is not organic
    expect(channelFor(t({ r: 'l.instagram.com' }), false)).toBe('SOCIAL');
    expect(channelFor(t({ r: 'lm.facebook.com' }), false)).toBe('SOCIAL');
    expect(channelFor(t({ s: 'facebook' }), false)).toBe('SOCIAL');
    expect(channelFor(t({ r: 'www.google.co.in' }), false)).toBe('ORGANIC_SEARCH');
    expect(channelFor(t({ r: 'www.bing.com' }), false)).toBe('ORGANIC_SEARCH');
    expect(channelFor(t({ r: 'patnablog.in' }), false)).toBe('REFERRAL');
    expect(channelFor(t({ s: 'newsletter' }), false)).toBe('REFERRAL');
    expect(channelFor(t({}), false)).toBe('DIRECT');
  });

  test('an untagged WhatsApp share arrives with no referrer, so it is Direct', () => {
    const w = visit('/venues/patna');
    expect(isDirect(w)).toBe(true);
    expect(channelFor(w, false)).toBe('DIRECT');
  });
});

describe('first touch and last non-direct touch', () => {
  test('a first Direct visit is the first touch, with no last non-direct touch', () => {
    const c = nextCookie(null, visit('/'), NOW);
    expect(c.ft.p).toBe('/');
    expect(c.lt).toBeNull();
    expect(c.e).toBe(NOW + MAX_AGE_MS);
  });

  test('the first touch is never replaced; a Direct visit never replaces the last non-direct one', () => {
    let c = nextCookie(null, visit('/', 'https://www.google.com/'), NOW);
    expect(c.ft.r).toBe('www.google.com');
    expect(c.lt?.r).toBe('www.google.com');
    c = nextCookie(c, visit('/plan?utm_source=instagram&utm_campaign=venue_week', '', NOW + DAY), NOW + DAY);
    expect(c.ft.r).toBe('www.google.com');
    expect(c.lt?.c).toBe('venue_week');
    c = nextCookie(c, visit('/', '', NOW + 2 * DAY), NOW + 2 * DAY);
    expect(c.lt?.c).toBe('venue_week');
    expect(c.ft.t).toBe(NOW);
  });

  test('expiry is absolute: later visits never extend it, and after 90 days a new first touch starts', () => {
    let c = nextCookie(null, visit('/', 'https://www.google.com/'), NOW);
    c = nextCookie(c, visit('/?utm_campaign=x', '', NOW + 80 * DAY), NOW + 80 * DAY);
    expect(c.e).toBe(NOW + MAX_AGE_MS);
    expect(maxAgeSeconds(c, NOW + 80 * DAY)).toBe(10 * 24 * 60 * 60);
    const later = NOW + 91 * DAY;
    c = nextCookie(c, visit('/', '', later), later);
    expect(c.ft.t).toBe(later);
    expect(c.ft.r).toBeUndefined();
    expect(c.lt).toBeNull();
    expect(c.e).toBe(later + MAX_AGE_MS);
  });
});

describe('cookie size', () => {
  const longest = (now: number): Touch => ({ t: now, p: `/${'p'.repeat(LIMITS.path - 1)}`, s: 's'.repeat(LIMITS.utm), m: 'm'.repeat(LIMITS.utm), c: 'c'.repeat(LIMITS.utm), n: 'n'.repeat(LIMITS.utm), g: 1, r: `${'r'.repeat(LIMITS.host - 4)}.com`, gp: 'GP-12345678' });

  test('the longest possible cookie still fits, so normally nothing is trimmed', () => {
    const c: SourceCookie = { v: 1, e: NOW + MAX_AGE_MS, ft: longest(NOW), lt: longest(NOW) };
    expect(encodeCookie(c).length).toBeLessThanOrEqual(MAX_COOKIE_BYTES);
    expect(trimCookie(c)).toEqual(c);
    expect(encodeCookie({ ...c, lt: null }).length).toBeLessThan(600);
  });

  test('when too long, the last touch is trimmed in a fixed order and the first touch is kept whole', () => {
    const c: SourceCookie = { v: 1, e: NOW + MAX_AGE_MS, ft: longest(NOW), lt: longest(NOW) };
    const full = encodeCookie(c).length;
    const step1 = trimCookie(c, full - 1);
    expect(step1.lt?.n).toBeUndefined();
    expect(step1.lt?.p).toBeDefined();
    const all = trimCookie(c, encodeCookie({ ...c, lt: null }).length);
    expect(all.lt).toBeNull();
    expect(all.ft).toEqual(c.ft);
    expect(trimCookie(c, 10).ft).toEqual(c.ft); // even an impossible cap never drops the first touch
  });
});

describe('the server reads the cookie as untrusted', () => {
  const good = (): SourceCookie => nextCookie(null, visit('/?utm_source=instagram&utm_campaign=venue_week'), NOW);

  test('a cookie the browser wrote reads back the same', () => {
    expect(parseCookie(encodeCookie(good()), NOW + DAY)).toEqual(good());
  });

  test('missing, broken, oversized or wrong-version cookies give nothing', () => {
    expect(parseCookie(undefined, NOW)).toBeNull();
    expect(parseCookie('not-base64-json!!', NOW)).toBeNull();
    expect(parseCookie('A'.repeat(MAX_COOKIE_BYTES + 1), NOW)).toBeNull();
    expect(parseCookie(b64({ ...good(), v: 2 }), NOW)).toBeNull();
    expect(parseCookie(b64({ v: 1, e: NOW + DAY, ft: { t: 'yesterday' }, lt: null }), NOW)).toBeNull();
  });

  test('run out, a life longer than 90 days, or a first touch in the future or too old: not used', () => {
    expect(parseCookie(encodeCookie(good()), NOW + MAX_AGE_MS)).toBeNull();
    expect(parseCookie(b64({ ...good(), e: NOW + 400 * DAY }), NOW)).toBeNull();
    expect(parseCookie(b64({ v: 1, e: NOW + 2 * DAY, ft: { t: NOW + DAY }, lt: null }), NOW)).toBeNull();
    expect(parseCookie(b64({ v: 1, e: NOW + DAY, ft: { t: NOW - 100 * DAY }, lt: null }), NOW)).toBeNull();
  });

  test('a channel or any other key the browser adds is dropped, never read', () => {
    const forged = { ...good(), channel: 'PARTNER', ft: { ...good().ft, channel: 'PARTNER', verified: true } };
    const out = parseCookie(b64(forged), NOW)!;
    expect(out).not.toHaveProperty('channel');
    expect(out.ft).not.toHaveProperty('channel');
    expect(out.ft).not.toHaveProperty('verified');
  });

  test('bad values inside a good cookie are dropped one by one; own-site referrers and bad partner codes too', () => {
    const c = { v: 1, e: NOW + DAY, ft: { t: NOW - 1000, p: '/a?b=c', s: 'Insta Gram', c: 'ok_one', r: 'www.shaadishopping.com', gp: 'GP-1 OR 1=1' }, lt: null };
    expect(parseCookie(b64(c), NOW)?.ft).toEqual({ t: NOW - 1000, c: 'ok_one' });
  });

  test('a "last non-direct" touch that is Direct, or older than the first, is dropped', () => {
    expect(parseCookie(b64({ ...good(), lt: { t: NOW } }), NOW)?.lt).toBeNull();
    expect(parseCookie(b64({ ...good(), lt: { t: NOW - DAY, c: 'x' } }), NOW)?.lt).toBeNull();
  });
});
