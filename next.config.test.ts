/// <reference types="bun-types" />
import { describe, test, expect } from 'bun:test';
// The same matcher Next.js uses for `redirects()` sources, so these tests exercise real routing behaviour.
// @ts-expect-error — Next bundles this compiled copy without type declarations
import { match, compile } from 'next/dist/compiled/path-to-regexp';
import nextConfig, { NON_BIHAR_CITY_SLUGS } from './next.config';
import { existsSync, readdirSync } from 'node:fs';
import { BIHAR_CITIES } from './data/biharCities';

type Redirect = { source: string; destination: string; permanent: boolean };

async function resolve(path: string): Promise<{ to: string; permanent: boolean } | null> {
  const redirects = (await nextConfig.redirects!()) as Redirect[];
  for (const r of redirects) {
    if ('has' in r) continue; // host-based rule (bare domain → www) is not what these tests are about
    const m = match(r.source, { decode: decodeURIComponent })(path);
    if (m) return { to: compile(r.destination)(m.params as object), permanent: r.permanent };
  }
  return null;
}

describe('non-Bihar city pages redirect to Patna (temporary)', () => {
  test.each(NON_BIHAR_CITY_SLUGS)('/cities/%s → /cities/patna (307, not permanent)', async (city) => {
    expect(await resolve(`/cities/${city}`)).toEqual({ to: '/cities/patna', permanent: false });
  });

  test('category pages keep their category: /cities/delhi/venue → /cities/patna/venue', async () => {
    expect(await resolve('/cities/delhi/venue')).toEqual({ to: '/cities/patna/venue', permanent: false });
    expect(await resolve('/cities/goa/photo-video')).toEqual({ to: '/cities/patna/photo-video', permanent: false });
  });

  test('Patna and every Bihar city are NOT redirected — they are real, served pages', async () => {
    for (const city of ['patna', ...Object.keys(BIHAR_CITIES)]) {
      expect(await resolve(`/cities/${city}`)).toBeNull();
      expect(await resolve(`/cities/${city}/venue`)).toBeNull();
    }
  });

  test('a city merely starting with a redirected name is not caught (exact match only)', async () => {
    expect(await resolve('/cities/delhi-ncr')).toBeNull();
    expect(await resolve('/cities/goa-beach')).toBeNull();
  });

  test('no Bihar city is ever on the redirect list', () => {
    expect(NON_BIHAR_CITY_SLUGS.filter((c) => c === 'patna' || c in BIHAR_CITIES)).toEqual([]);
  });
});

type HeaderRule = { source: string; headers: { key: string; value: string }[] };

// Mirrors Next.js: every matching rule applies in order, and a later value for the same key overrides an earlier one.
async function headersFor(path: string): Promise<Record<string, string>> {
  const rules = (await nextConfig.headers!()) as HeaderRule[];
  const out: Record<string, string> = {};
  for (const r of rules) {
    if (!match(r.source, { decode: decodeURIComponent })(path)) continue;
    for (const h of r.headers) out[h.key.toLowerCase()] = h.value;
  }
  return out;
}

describe('proposal pages carry a secret link — never indexed, never leaked as a Referer', () => {
  const page = `/proposal/${'a'.repeat(43)}`;

  test('noindex + no-referrer override the site-wide values', async () => {
    const h = await headersFor(page);
    expect(h['x-robots-tag']).toBe('noindex, nofollow');
    expect(h['referrer-policy']).toBe('no-referrer');
  });

  test('the site-wide security headers still apply to the proposal page', async () => {
    const h = await headersFor(page);
    expect(h['x-frame-options']).toBe('DENY');
    expect(h['x-content-type-options']).toBe('nosniff');
  });

  test('other pages keep the normal referrer policy and are indexable', async () => {
    const h = await headersFor('/venues/patna');
    expect(h['x-robots-tag']).toBeUndefined();
    expect(h['referrer-policy']).toBe('strict-origin-when-cross-origin');
  });
});

type Rewrite = { source: string; destination: string };

describe('client invitations (pages in content/invitations/<slug>/)', () => {
  async function rewriteFor(path: string): Promise<string | null> {
    const rules = (await nextConfig.rewrites!()) as Rewrite[];
    for (const r of rules) {
      const m = match(r.source, { decode: decodeURIComponent })(path);
      if (m) return compile(r.destination)(m.params as object);
    }
    return null;
  }

  // 31 Dec 2026: Vercel serves public/invitations/<slug>/index.html at /invitations/<slug> before any route, so a turned-off invitation opened.
  test('no invitation page is in public/, where it would open past the switch', () => {
    for (const s of readdirSync('public/invitations')) expect(existsSync(`public/invitations/${s}/index.html`)).toBe(false);
    for (const s of ['braj-aakriti', 'paused', 'sudhanshu-shreya']) expect(existsSync(`content/invitations/${s}/index.html`)).toBe(true);
  });

  test('an invitation opens only through the route staff can switch off; its pictures are served as they are', async () => {
    const redirectTo = async (path: string) => {
      for (const r of (await nextConfig.redirects!()) as Redirect[]) { const m = match(r.source)(path); if (m && r.source.startsWith('/invitations')) return compile(r.destination)(m.params as object); }
      return null;
    };
    for (const p of ['braj-aakriti', 'braj-aakriti/index.html', 'sudhanshu-shreya/assets/og.jpg']) expect(await rewriteFor(`/invitations/${p}`)).toBeNull();
    expect(await redirectTo('/invitations/braj-aakriti/index.html')).toBe('/invitations/braj-aakriti');
    expect(await redirectTo('/invitations/braj-aakriti')).toBeNull();
    expect(await redirectTo('/invitations/sudhanshu-shreya/assets/og.jpg')).toBeNull();
  });

  test('invitations are never indexed, and keep the site-wide security headers', async () => {
    const h = await headersFor('/invitations/sudhanshu-shreya');
    expect(h['x-robots-tag']).toBe('noindex, nofollow');
    expect(h['x-content-type-options']).toBe('nosniff');
  });

  test('client brochures open at their short address, and are never indexed', async () => {
    expect(await rewriteFor('/brochures/imperial-garden-engagement')).toBe('/brochures/imperial-garden-engagement/index.html');
    expect(await rewriteFor('/brochures/imperial-garden-engagement/img/logo.png')).toBeNull();
    const h = await headersFor('/brochures/imperial-garden-engagement');
    expect(h['x-robots-tag']).toBe('noindex, nofollow');
    expect(h['x-content-type-options']).toBe('nosniff');
  });
});

test('the Patna planning category forwards to the wedding planning page (permanent)', async () => {
  expect(await resolve('/cities/patna/planning')).toEqual({ to: '/wedding-planner-patna', permanent: true });
  expect(await resolve('/cities/gaya/planning')).toBeNull();
});
