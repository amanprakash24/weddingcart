/// <reference types="bun-types" />
import { describe, test, expect, mock } from 'bun:test';

// Locks in the rule the route-level revalidation relies on: only a PUBLISHED vendor renders; anything
// else is a 404 with noindex metadata. If this check were weakened, revalidating the page would just
// re-render the unpublished vendor.
const rows: Record<string, { status: string; image?: string }> = {};
const findBySlug = mock(async (slug: string) => {
  const row = rows[slug];
  if (!row) return null;
  return {
    slug, status: row.status, name: 'The Grand Venue', city: 'Patna', address: '', ownerPhone: '',
    categoryId: 'cat-1', description: 'A venue.', priceMin: 1000, priceMax: 2000, rating: 4.5, reviewCount: 0,
    image: row.image ?? 'a.jpg', faqs: [],
  };
});
mock.module('@/repositories/vendor.repository', () => ({ vendorRepository: { findBySlug, findMany: mock(async () => ({ data: [] })) } }));
let categorySlug = 'venue';
mock.module('@/repositories/category.repository', () => ({ categoryRepository: { findById: mock(async () => ({ slug: categorySlug })) } }));
mock.module('@/components/VendorDetailClient', () => ({ default: () => null }));
mock.module('@/components/JsonLd', () => ({ JsonLd: () => null }));
// Roadmap 1.4: the page reads published couple reviews through review.service. With this empty stub that read fails — and the page
// must still render (it falls back to no reviews).
mock.module('@/lib/prisma', () => ({ prisma: {} }));

const page = await import('./page');
const params = (id: string) => ({ params: Promise.resolve({ id }) });

describe('/vendors/[id] — only PUBLISHED vendors are public', () => {
  test('PUBLISHED: normal metadata, indexable', async () => {
    rows['published-venue'] = { status: 'PUBLISHED' };
    const meta = await page.generateMetadata(params('published-venue'));
    expect(JSON.stringify(meta.title)).toContain('The Grand Venue');
    expect(meta.robots).toEqual({ index: true, follow: true });
  });

  // 2 Jan 2027: an incomplete listing keeps its page for whoever has the link, and is kept from Google.
  test('PUBLISHED but incomplete: its page opens, noindex', async () => {
    rows['no-photo'] = { status: 'PUBLISHED', image: '' };
    expect((await page.generateMetadata(params('no-photo'))).robots).toEqual({ index: false, follow: true });
  });

  test.each(['DRAFT', 'PENDING_VERIFICATION'])('%s: "Not Found" metadata with noindex, and the page 404s', async (status) => {
    rows['hidden-venue'] = { status };
    const meta = await page.generateMetadata(params('hidden-venue'));
    expect(meta.title).toBe('Not Found');
    expect(meta.robots).toEqual({ index: false, follow: false });
    // notFound() throws Next's HTTP-error signal (digest NEXT_HTTP_ERROR_FALLBACK;404).
    const err = await page.default(params('hidden-venue')).then(() => null, (e: unknown) => e as { digest?: string });
    expect(err?.digest).toContain('404');
  });

  test('missing vendor: same 404 + noindex', async () => {
    const meta = await page.generateMetadata(params('does-not-exist'));
    expect(meta.robots).toEqual({ index: false, follow: false });
    const err = await page.default(params('does-not-exist')).then(() => null, (e: unknown) => e as { digest?: string });
    expect(err?.digest).toContain('404');
  });
});

describe('/vendors/[id] — couple reviews (Roadmap 1.4)', () => {
  test('a published vendor still renders when the reviews cannot be read', async () => {
    rows['published-venue'] = { status: 'PUBLISHED' };
    categorySlug = 'photo-video'; // venues forward to /venues (below); any other category renders here
    const el = (await page.default(params('published-venue'))) as { props: { children: unknown[] } };
    expect(el).toBeTruthy();
    const json = JSON.stringify(el, (_k, v) => (typeof v === 'function' ? undefined : v));
    expect(json).toContain('"verified":null');
  });
});

// 19 Nov 2026: venues have one master page at /venues/<slug>; an old /vendors/<venue> link forwards there permanently.
describe('/vendors/[id] — a venue forwards to its master page', () => {
  test('permanent redirect to /venues/<slug>', async () => {
    rows['published-venue'] = { status: 'PUBLISHED' };
    categorySlug = 'venue';
    const err = await page.default(params('published-venue')).then(() => null, (e: unknown) => e as { digest?: string });
    expect(err?.digest).toContain('NEXT_REDIRECT');
    expect(err?.digest).toContain('/venues/published-venue');
    expect(err?.digest).toContain('308');
  });
});
