// Enquiry source tracking (Phase 1a, 28 Dec 2026). Pure: no database, no DOM. Used by the browser (components/analytics/
// SourceCapture.tsx) to keep the first-party cookie `ss_src` up to date, and by the server (lib/attribution/server.ts) to read it
// back when an enquiry is saved.
//
// The cookie is written by the browser, so the server treats it as UNTRUSTED: it is parsed again with a strict schema, every value
// is cut to its limit and checked against a small character set, and the channel is always worked out here on the server. Nothing in
// it is ever referral or commission evidence: a partner code is only "seen, not verified" (docs/wedding-os/14-growth-partner.md —
// referrals are still verified by staff by hand). No personal data is kept in it.
//
// Two touches:
//   ft  first touch — the first visit in the cookie's life, whatever its channel (Direct counts). Never replaced.
//   lt  last non-direct touch — the latest visit that came from somewhere (a tag, a partner code, an outside site). A Direct visit
//       never replaces it.
// The cookie lives a FIXED 90 days from the first touch (absolute, not sliding): later visits never extend it, so the first touch
// stays the real first visit of that window. When it runs out, the next visit starts a new cookie with a new first touch.
import { z } from 'zod';

export const COOKIE_NAME = 'ss_src';
export const COOKIE_VERSION = 1;
// Bumped whenever channelFor changes, and stored on every saved touch, so old and new rules can be told apart in reports.
export const RULE_VERSION = 1;
export const MAX_AGE_MS = 90 * 24 * 60 * 60 * 1000;
// A browser clock a little ahead of the server's is not a forgery.
const CLOCK_SKEW_MS = 10 * 60 * 1000;
// The encoded cookie never goes over this. The field limits below already keep a full cookie under it (about 1,100 bytes at
// worst); trimCookie is the fixed fallback, and it never drops the first touch.
export const MAX_COOKIE_BYTES = 1200;

export const LIMITS = { path: 80, utm: 40, host: 64 } as const;

// One visit, in the cookie's short keys.
export interface Touch {
  t: number; // when (ms since 1970)
  p?: string; // landing page path, no query
  s?: string; // utm_source
  m?: string; // utm_medium
  c?: string; // utm_campaign
  n?: string; // utm_content
  g?: 1; // a Google Ads click id (gclid) was present; the id itself is not kept
  r?: string; // outside referrer host
  gp?: string; // a partner code that was on the link: seen, never verified here
}

export interface SourceCookie {
  v: typeof COOKIE_VERSION;
  e: number; // absolute expiry: first touch + 90 days
  ft: Touch;
  lt: Touch | null;
}

export type Channel = 'PARTNER' | 'CAMPAIGN' | 'SOCIAL' | 'ORGANIC_SEARCH' | 'REFERRAL' | 'DIRECT';

// ---- cleaning: the same on both sides, so the browser never writes what the server would throw away ----

const UTM_RE = /^[a-z0-9._+-]+$/;
const PATH_RE = /^\/[A-Za-z0-9/_.~%-]*$/;
const HOST_RE = /^(?=.{1,64}$)[a-z0-9-]+(\.[a-z0-9-]+)+$/;
const GP_RE = /^GP-\d{1,8}$/;

export function cleanUtm(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined;
  const s = v.trim().toLowerCase().replace(/\s+/g, '_').slice(0, LIMITS.utm);
  return s && UTM_RE.test(s) ? s : undefined;
}

export function cleanPath(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined;
  const s = v.split(/[?#]/)[0].slice(0, LIMITS.path);
  return PATH_RE.test(s) ? s : undefined;
}

export function cleanHost(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined;
  const s = v.trim().toLowerCase().replace(/\.$/, '');
  return HOST_RE.test(s) ? s : undefined;
}

export function cleanPartnerCode(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined;
  const s = v.trim().toUpperCase();
  return GP_RE.test(s) ? s : undefined;
}

// Our own addresses are never an outside referrer.
export function isOwnHost(host: string, extra: string[] = []): boolean {
  const own = ['shaadishopping.com', 'localhost', ...extra.map((h) => h.toLowerCase())];
  return own.some((o) => host === o || host.endsWith(`.${o}`));
}

// Reads a visit from the address it landed on and where it came from. `ownHost` is the site's own host (the browser's
// location.hostname), so a click from one of our own pages never counts as a referral.
export function touchFromVisit(href: string, referrer: string, now: number, ownHost?: string): Touch {
  const url = new URL(href);
  const q = url.searchParams;
  const touch: Touch = { t: now };
  const p = cleanPath(url.pathname);
  if (p) touch.p = p;
  const s = cleanUtm(q.get('utm_source'));
  if (s) touch.s = s;
  const m = cleanUtm(q.get('utm_medium'));
  if (m) touch.m = m;
  const c = cleanUtm(q.get('utm_campaign'));
  if (c) touch.c = c;
  const n = cleanUtm(q.get('utm_content'));
  if (n) touch.n = n;
  if (q.get('gclid')) touch.g = 1;
  const gp = cleanPartnerCode(q.get('gp'));
  if (gp) touch.gp = gp;
  if (referrer) {
    try {
      const r = cleanHost(new URL(referrer).hostname);
      if (r && !isOwnHost(r, ownHost ? [ownHost] : [])) touch.r = r;
    } catch {
      // an unreadable referrer is no referrer
    }
  }
  return touch;
}

// Direct = we saw the visit and it came from nowhere we can name.
export function isDirect(t: Touch, ownHosts: string[] = []): boolean {
  return !t.s && !t.m && !t.c && !t.n && !t.g && !t.gp && !(t.r && !isOwnHost(t.r, ownHosts));
}

// ---- the cookie's life ----

// The cookie after one more page load. No cookie, a run-out cookie or an unreadable one: a new cookie starts with this visit as its
// first touch, and its 90 days start now. Otherwise the first touch and the expiry are kept as they are, and the last non-direct
// touch is replaced only by a visit that is not Direct.
export function nextCookie(prev: SourceCookie | null, visit: Touch, now: number): SourceCookie {
  const fresh = !prev || now >= prev.e;
  if (fresh) {
    return { v: COOKIE_VERSION, e: now + MAX_AGE_MS, ft: visit, lt: isDirect(visit) ? null : visit };
  }
  return { ...prev, lt: isDirect(visit) ? prev.lt : visit };
}

// Seconds the browser should keep the cookie: what is left of the fixed 90 days, never more.
export function maxAgeSeconds(c: SourceCookie, now: number): number {
  return Math.max(0, Math.floor((c.e - now) / 1000));
}

// ---- encoding ----

function toBase64Url(s: string): string {
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(s: string): string {
  const b = s.replace(/-/g, '+').replace(/_/g, '/');
  return atob(b + '='.repeat((4 - (b.length % 4)) % 4));
}

export function encodeCookie(c: SourceCookie): string {
  return toBase64Url(JSON.stringify(c));
}

// Fixed order when a cookie is too long: drop the last touch's content tag, then its landing page, then its referrer host, then the
// whole last touch. The first touch is never dropped; its own limits keep it well under the cap.
export function trimCookie(c: SourceCookie, maxBytes = MAX_COOKIE_BYTES): SourceCookie {
  let out: SourceCookie = { ...c, ft: { ...c.ft }, lt: c.lt ? { ...c.lt } : null };
  const steps: Array<(x: SourceCookie) => SourceCookie> = [
    (x) => (x.lt ? { ...x, lt: { ...x.lt, n: undefined } } : x),
    (x) => (x.lt ? { ...x, lt: { ...x.lt, p: undefined } } : x),
    (x) => (x.lt ? { ...x, lt: { ...x.lt, r: undefined } } : x),
    (x) => ({ ...x, lt: null }),
  ];
  for (const step of steps) {
    if (encodeCookie(out).length <= maxBytes) break;
    out = step(out);
  }
  return out;
}

// ---- reading it back on the server ----

const touchSchema = z
  .object({
    t: z.number().int().positive(),
    p: z.string().max(LIMITS.path).optional(),
    s: z.string().max(LIMITS.utm).optional(),
    m: z.string().max(LIMITS.utm).optional(),
    c: z.string().max(LIMITS.utm).optional(),
    n: z.string().max(LIMITS.utm).optional(),
    g: z.literal(1).optional(),
    r: z.string().max(LIMITS.host).optional(),
    gp: z.string().max(12).optional(),
  })
  .strip(); // unknown keys (a "channel" the browser made up, say) are dropped, never read

const cookieSchema = z
  .object({ v: z.literal(COOKIE_VERSION), e: z.number().int().positive(), ft: touchSchema, lt: touchSchema.nullable() })
  .strip();

// Every value checked again with the same cleaners the browser uses; a value that fails is dropped, the rest of the touch kept.
function recheck(t: z.infer<typeof touchSchema>): Touch {
  const out: Touch = { t: t.t };
  const p = cleanPath(t.p);
  if (p && p === t.p) out.p = p; // the browser never writes a query or fragment here
  for (const k of ['s', 'm', 'c', 'n'] as const) {
    const v = cleanUtm(t[k]);
    if (v && v === t[k]) out[k] = v;
  }
  if (t.g === 1) out.g = 1;
  const r = cleanHost(t.r);
  if (r && !isOwnHost(r)) out.r = r;
  const gp = cleanPartnerCode(t.gp);
  if (gp) out.gp = gp;
  return out;
}

const inWindow = (t: number, now: number) => t <= now + CLOCK_SKEW_MS && t >= now - MAX_AGE_MS;

// The cookie as the server will use it, or null (no touch is saved; the enquiry itself is never refused for it).
export function parseCookie(raw: string | undefined | null, now: number): SourceCookie | null {
  if (!raw || raw.length > MAX_COOKIE_BYTES) return null;
  let json: unknown;
  try {
    json = JSON.parse(fromBase64Url(raw));
  } catch {
    return null;
  }
  const parsed = cookieSchema.safeParse(json);
  if (!parsed.success) return null;
  const { e, ft, lt } = parsed.data;
  // The 90 days are fixed from the first touch: a cookie claiming a longer life, or one that has run out, is not used.
  if (e > ft.t + MAX_AGE_MS + CLOCK_SKEW_MS || now >= e) return null;
  if (!inWindow(ft.t, now)) return null;
  const first = recheck(ft);
  let last = lt && inWindow(lt.t, now) && lt.t >= ft.t ? recheck(lt) : null;
  if (last && isDirect(last)) last = null; // a "last non-direct" touch that is Direct after checking is not one
  return { v: COOKIE_VERSION, e, ft: first, lt: last };
}

// ---- channels (first match wins) ----

const SOCIAL = ['instagram', 'facebook', 'fb', 'youtube', 'twitter', 'x', 'linkedin', 'lnkd', 'pinterest', 'whatsapp', 'threads'];
const SOCIAL_HOSTS = ['instagram.com', 'facebook.com', 'fb.com', 'youtube.com', 'youtu.be', 'twitter.com', 'x.com', 't.co', 'linkedin.com', 'lnkd.in', 'pinterest.com', 'pin.it', 'threads.net', 'whatsapp.com', 'wa.me'];
const SEARCH_HOSTS = ['google.', 'bing.com', 'duckduckgo.com', 'search.yahoo.com', 'yandex.', 'ecosia.org'];

const hostIs = (host: string, list: string[]) =>
  list.some((h) => (h.endsWith('.') ? host === h.slice(0, -1) || host.startsWith(h) || host.includes(`.${h}`) : host === h || host.endsWith(`.${h}`)));

// `partnerApproved`: the server found an APPROVED Growth Partner with this touch's code. A code nobody holds is ignored.
export function channelFor(t: Touch, partnerApproved: boolean): Channel {
  if (t.gp && partnerApproved) return 'PARTNER';
  if (t.c || t.g) return 'CAMPAIGN';
  if ((t.s && SOCIAL.includes(t.s)) || (t.r && hostIs(t.r, SOCIAL_HOSTS))) return 'SOCIAL';
  if (t.r && hostIs(t.r, SEARCH_HOSTS)) return 'ORGANIC_SEARCH';
  if (t.r || t.s || t.m) return 'REFERRAL';
  return 'DIRECT';
}
