/// <reference types="bun-types" />
import { describe, test, expect, mock } from 'bun:test';
import { NextRequest } from 'next/server';
import { NotFoundError } from '@/lib/errors';

// Mocks `@/lib/prisma` (satisfies lib/auth/rateLimit.ts's — and, transitively,
// lib/adminAuth.ts's GET-only — import chain; no DATABASE_URL/DB connection
// needed) and `@/services/vendorApplication.service` (isolates the route's
// own rate-limit/validation logic from the real service, which has its own
// coverage), same technique as app/api/consultations/route.test.ts and
// app/api/events/[id]/orders/route.test.ts.
function makeLoginAttemptStore() {
  const rows: { identifier: string; success: boolean; createdAt: Date }[] = [];
  return {
    count: mock(async (args: { where: { identifier: string; createdAt: { gt: Date } } }) => {
      const { identifier, createdAt } = args.where;
      return rows.filter((r) => r.identifier === identifier && r.createdAt.getTime() > createdAt.gt.getTime()).length;
    }),
    create: mock(async (args: { data: { identifier: string; success: boolean } }) => {
      const row = { ...args.data, createdAt: new Date() };
      rows.push(row);
      return row;
    }),
  };
}

function postRequest(body: unknown, ip = '1.2.3.4') {
  return new NextRequest('http://localhost/api/vendor-applications', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': ip },
    body: JSON.stringify(body),
  });
}

async function loadRouteWith(
  loginAttemptStore: ReturnType<typeof makeLoginAttemptStore>,
  create = mock(async (input: unknown) => ({
    ...(input as object),
    id: 'app-1',
    status: 'NEW',
    category: { name: 'Photography' },
  }))
) {
  mock.module('@/lib/prisma', () => ({ prisma: { loginAttempt: loginAttemptStore } }));
  mock.module('@/services/vendorApplication.service', () => ({ vendorApplicationService: { create } }));
  const route = await import('./route');
  return { POST: route.POST, create };
}

// Photos must be our own onboarding uploads (8 Dec 2026): an image in our Cloudinary account, under the onboarding folder.
process.env.CLOUDINARY_CLOUD_NAME = 'test-cloud';
const ownPhoto = (name: string) => `https://res.cloudinary.com/test-cloud/image/upload/v1/shaadishopping/vendor-onboarding/${name}.jpg`;

// Matches the exact shape components/VendorOnboardingClient.tsx submits:
// businessName/ownerName/ownerPhone/ownerEmail/category/city/priceMin/
// priceMax/experience/description/instagram/website (spread from `form`)
// plus portfolioImages always, foodMenuImages only for venue category.
// Notably no coverImage — the live form never sends it.
const VALID_BODY = {
  businessName: 'Royal Wedding Photography',
  ownerName: 'Aman Singh',
  ownerPhone: '9876543210',
  ownerEmail: 'aman@example.com',
  category: 'cat-1',
  city: 'Patna',
  priceMin: 25000,
  priceMax: 100000,
  experience: '3–5 years',
  description: 'We do great photography.',
  instagram: '@royalwedding',
  website: 'https://royalwedding.example.com',
  portfolioImages: [
    ownPhoto('1'),
    ownPhoto('2'),
    ownPhoto('3'),
  ],
};

describe('POST /api/vendor-applications — rate limiting', () => {
  test('allows requests under the threshold, then rejects with 429 once exceeded', async () => {
    const store = makeLoginAttemptStore();
    const { POST } = await loadRouteWith(store);

    for (let i = 0; i < 5; i++) {
      const res = await POST(postRequest(VALID_BODY));
      expect(res.status).toBe(201);
    }
    const blocked = await POST(postRequest(VALID_BODY));
    expect(blocked.status).toBe(429);
    const body = await blocked.json();
    expect(body.success).toBe(false);
  });

  test('does not let one IP exhaust the limit for another IP', async () => {
    const store = makeLoginAttemptStore();
    const { POST } = await loadRouteWith(store);

    for (let i = 0; i < 5; i++) {
      await POST(postRequest(VALID_BODY, '1.2.3.4'));
    }
    expect((await POST(postRequest(VALID_BODY, '1.2.3.4'))).status).toBe(429);
    expect((await POST(postRequest(VALID_BODY, '9.9.9.9'))).status).toBe(201);
  });
});

describe('POST /api/vendor-applications — request validation', () => {
  test('a valid application succeeds and reaches vendorApplicationService.create with the parsed fields', async () => {
    const store = makeLoginAttemptStore();
    const { POST, create } = await loadRouteWith(store);

    const res = await POST(postRequest(VALID_BODY));

    expect(res.status).toBe(201);
    expect(create).toHaveBeenCalledTimes(1);
    const [input] = create.mock.calls[0] as [Record<string, unknown>];
    expect(input.businessName).toBe('Royal Wedding Photography');
    expect(input.ownerName).toBe('Aman Singh');
    expect(input.ownerPhone).toBe('9876543210');
    expect(input.ownerEmail).toBe('aman@example.com');
    expect(input.category).toBe('cat-1');
    expect(input.city).toBe('Patna');
    expect(input.priceMin).toBe(25000);
    expect(input.priceMax).toBe(100000);
    expect(input.portfolioImages).toEqual(VALID_BODY.portfolioImages);
  });

  test('a missing businessName is rejected before the service is invoked', async () => {
    const store = makeLoginAttemptStore();
    const { businessName: _omit, ...rest } = VALID_BODY;
    const { POST, create } = await loadRouteWith(store);

    const res = await POST(postRequest(rest));

    expect(res.status).toBe(400);
    expect(create).not.toHaveBeenCalled();
  });

  test('a missing ownerName is rejected before the service is invoked', async () => {
    const store = makeLoginAttemptStore();
    const { ownerName: _omit, ...rest } = VALID_BODY;
    const { POST, create } = await loadRouteWith(store);

    const res = await POST(postRequest(rest));

    expect(res.status).toBe(400);
    expect(create).not.toHaveBeenCalled();
  });

  test('a malformed ownerPhone (not 10 digits) is rejected before the service is invoked', async () => {
    const store = makeLoginAttemptStore();
    const { POST, create } = await loadRouteWith(store);

    const res = await POST(postRequest({ ...VALID_BODY, ownerPhone: '12345' }));

    expect(res.status).toBe(400);
    expect(create).not.toHaveBeenCalled();
  });

  test.each([
    ['+91 98765 43210', 'the form placeholder — the exact input that produced "Invalid request" in production'],
    ['98765 43210', 'a space in the middle'],
    ['98765-43210', 'a dash'],
    ['+919876543210', 'international, no spaces'],
    ['09876543210', 'leading zero'],
  ])('ownerPhone %p (%s) is accepted and normalized to the bare 10 digits', async (phone) => {
    const store = makeLoginAttemptStore();
    const { POST, create } = await loadRouteWith(store);

    const res = await POST(postRequest({ ...VALID_BODY, ownerPhone: phone }));

    expect(res.status).toBe(201);
    const [input] = create.mock.calls[0] as [Record<string, unknown>];
    expect(input.ownerPhone).toBe('9876543210');
  });

  test.each([['12345'], ['+1 415 555 2671'], ['5876543210'], ['abcdefghij'], ['']])(
    'ownerPhone %p is rejected with a field-level issue naming ownerPhone, not just a generic error',
    async (phone) => {
      const store = makeLoginAttemptStore();
      const { POST, create } = await loadRouteWith(store);

      const res = await POST(postRequest({ ...VALID_BODY, ownerPhone: phone }));

      expect(res.status).toBe(400);
      expect(create).not.toHaveBeenCalled();
      const body = await res.json();
      expect(body.error).toBe('Some details are missing or not valid — please check and try again.');
      const phoneIssue = (body.issues as { path: string[]; message: string }[]).find((i) => i.path[0] === 'ownerPhone');
      expect(phoneIssue?.message).toContain('10-digit Indian mobile number');
    }
  );

  test('an invalid ownerEmail is rejected before the service is invoked', async () => {
    const store = makeLoginAttemptStore();
    const { POST, create } = await loadRouteWith(store);

    const res = await POST(postRequest({ ...VALID_BODY, ownerEmail: 'not-an-email' }));

    expect(res.status).toBe(400);
    expect(create).not.toHaveBeenCalled();
  });

  test('a blank ownerEmail ("") is accepted, matching the tolerant optional-email convention', async () => {
    const store = makeLoginAttemptStore();
    const { POST, create } = await loadRouteWith(store);

    const res = await POST(postRequest({ ...VALID_BODY, ownerEmail: '' }));

    expect(res.status).toBe(201);
    const [input] = create.mock.calls[0] as [Record<string, unknown>];
    expect(input.ownerEmail).toBe('');
  });

  test('an omitted ownerEmail defaults to an empty string, not undefined, matching the required-string service contract', async () => {
    const store = makeLoginAttemptStore();
    const { ownerEmail: _omit, ...rest } = VALID_BODY;
    const { POST, create } = await loadRouteWith(store);

    const res = await POST(postRequest(rest));

    expect(res.status).toBe(201);
    const [input] = create.mock.calls[0] as [Record<string, unknown>];
    expect(input.ownerEmail).toBe('');
  });

  test('a portfolioImages array over the cap is rejected before the service is invoked', async () => {
    const store = makeLoginAttemptStore();
    const { POST, create } = await loadRouteWith(store);

    const res = await POST(
      postRequest({ ...VALID_BODY, portfolioImages: Array.from({ length: 11 }, (_, i) => ownPhoto(`${i}`)) })
    );

    expect(res.status).toBe(400);
    expect(create).not.toHaveBeenCalled();
  });

  test('a non-URL portfolioImages entry is rejected before the service is invoked', async () => {
    const store = makeLoginAttemptStore();
    const { POST, create } = await loadRouteWith(store);

    const res = await POST(postRequest({ ...VALID_BODY, portfolioImages: ['not-a-url'] }));

    expect(res.status).toBe(400);
    expect(create).not.toHaveBeenCalled();
  });

  test('a foodMenuImages array over the cap is rejected before the service is invoked', async () => {
    const store = makeLoginAttemptStore();
    const { POST, create } = await loadRouteWith(store);

    const res = await POST(
      postRequest({ ...VALID_BODY, foodMenuImages: Array.from({ length: 6 }, (_, i) => ownPhoto(`menu-${i}`)) })
    );

    expect(res.status).toBe(400);
    expect(create).not.toHaveBeenCalled();
  });

  test('a negative priceMin is rejected before the service is invoked', async () => {
    const store = makeLoginAttemptStore();
    const { POST, create } = await loadRouteWith(store);

    const res = await POST(postRequest({ ...VALID_BODY, priceMin: -1 }));

    expect(res.status).toBe(400);
    expect(create).not.toHaveBeenCalled();
  });

  test('a non-integer priceMax is rejected before the service is invoked', async () => {
    const store = makeLoginAttemptStore();
    const { POST, create } = await loadRouteWith(store);

    const res = await POST(postRequest({ ...VALID_BODY, priceMax: 100000.5 }));

    expect(res.status).toBe(400);
    expect(create).not.toHaveBeenCalled();
  });

  test('missing priceMin/priceMax are accepted (optional, matching the schema default of 0)', async () => {
    const store = makeLoginAttemptStore();
    const { priceMin: _p1, priceMax: _p2, ...rest } = VALID_BODY;
    const { POST, create } = await loadRouteWith(store);

    const res = await POST(postRequest(rest));

    expect(res.status).toBe(201);
    const [input] = create.mock.calls[0] as [Record<string, unknown>];
    expect(input.priceMin).toBeUndefined();
    expect(input.priceMax).toBeUndefined();
  });

  test('coverImage is validated only when present in the payload — omitted is accepted', async () => {
    const store = makeLoginAttemptStore();
    const { POST, create } = await loadRouteWith(store);

    const res = await POST(postRequest(VALID_BODY));

    expect(res.status).toBe(201);
    const [input] = create.mock.calls[0] as [Record<string, unknown>];
    expect(input.coverImage).toBeUndefined();
  });

  test('a valid coverImage, when present, is accepted', async () => {
    const store = makeLoginAttemptStore();
    const { POST, create } = await loadRouteWith(store);

    const res = await POST(postRequest({ ...VALID_BODY, coverImage: ownPhoto('cover') }));

    expect(res.status).toBe(201);
    const [input] = create.mock.calls[0] as [Record<string, unknown>];
    expect(input.coverImage).toBe(ownPhoto('cover'));
  });

  test('an invalid coverImage, when present, is rejected before the service is invoked', async () => {
    const store = makeLoginAttemptStore();
    const { POST, create } = await loadRouteWith(store);

    const res = await POST(postRequest({ ...VALID_BODY, coverImage: 'not-a-url' }));

    expect(res.status).toBe(400);
    expect(create).not.toHaveBeenCalled();
  });

  test('valid capabilities are accepted and reach vendorApplicationService.create', async () => {
    const store = makeLoginAttemptStore();
    const { POST, create } = await loadRouteWith(store);

    const res = await POST(postRequest({ ...VALID_BODY, capabilities: ['HALDI', 'SANGEET'] }));

    expect(res.status).toBe(201);
    const [input] = create.mock.calls[0] as [Record<string, unknown>];
    expect(input.capabilities).toEqual(['HALDI', 'SANGEET']);
  });

  // The Venues block's property, halls and rooms (PR 5) must reach the service: the schema must not drop it as an unknown key.
  test("each category block's venue section reaches vendorApplicationService.create", async () => {
    const store = makeLoginAttemptStore();
    const { POST, create } = await loadRouteWith(store);
    const venue = { property: { propertyType: 'BANQUET' }, spaces: [{ name: 'Main Hall', seatedCapacity: 300 }] };
    const res = await POST(postRequest({ ...VALID_BODY, categoryBlocks: { 'cat-1': { pricing: { priceType: 'ON_QUOTE' }, venue } } }));
    expect(res.status).toBe(201);
    const [input] = create.mock.calls[0] as [{ categoryBlocks: Record<string, { venue?: unknown }> }];
    expect(input.categoryBlocks['cat-1'].venue).toEqual(venue);
  });

  // The category's question section (PR 6) must reach the service too.
  test("each category block's answers reach vendorApplicationService.create", async () => {
    const store = makeLoginAttemptStore();
    const { POST, create } = await loadRouteWith(store);
    const answers = { cuisines: ['Bihari'], minGuests: 100 };
    const res = await POST(postRequest({ ...VALID_BODY, categoryBlocks: { 'cat-1': { pricing: { priceType: 'ON_QUOTE' }, answers } } }));
    expect(res.status).toBe(201);
    const [input] = create.mock.calls[0] as [{ categoryBlocks: Record<string, { answers?: unknown }> }];
    expect(input.categoryBlocks['cat-1'].answers).toEqual(answers);
  });

  test('an invalid capability value is rejected before the service is invoked', async () => {
    const store = makeLoginAttemptStore();
    const { POST, create } = await loadRouteWith(store);

    const res = await POST(postRequest({ ...VALID_BODY, capabilities: ['NOT_A_REAL_FUNCTION'] }));

    expect(res.status).toBe(400);
    expect(create).not.toHaveBeenCalled();
  });

  test('omitted capabilities are accepted (optional)', async () => {
    const store = makeLoginAttemptStore();
    const { POST, create } = await loadRouteWith(store);

    const res = await POST(postRequest(VALID_BODY));

    expect(res.status).toBe(201);
    const [input] = create.mock.calls[0] as [Record<string, unknown>];
    expect(input.capabilities).toBeUndefined();
  });
});

describe('POST /api/vendor-applications — existing category-existence behavior still surfaces correctly', () => {
  test("a nonexistent category's NotFoundError from vendorApplicationService.create is mapped to a 404", async () => {
    const store = makeLoginAttemptStore();
    const create = mock(async () => {
      throw new NotFoundError('Category', 'cat-1');
    });
    const { POST } = await loadRouteWith(store, create);

    const res = await POST(postRequest(VALID_BODY));

    expect(res.status).toBe(404);
    expect(create).toHaveBeenCalledTimes(1);
  });
});

describe('POST /api/vendor-applications — photos must be our own uploads (8 Dec 2026)', () => {
  const foreign = [
    'https://cdn.example.com/1.jpg', // another website
    'https://res.cloudinary.com/someone-else/image/upload/v1/shaadishopping/vendor-onboarding/1.jpg', // another Cloudinary account
    'https://res.cloudinary.com/test-cloud/image/upload/v1/shaadishopping/vendors/1.jpg', // our permanent vendor media, not an upload
    'https://res.cloudinary.com/test-cloud/video/upload/v1/shaadishopping/vendor-onboarding/1.mp4', // a video sent as a photo
  ];

  for (const url of foreign) {
    test(`refuses ${url} in Our Work photos, menu photos or the cover — before anything is saved`, async () => {
      for (const body of [
        { ...VALID_BODY, portfolioImages: [ownPhoto('a'), url] },
        { ...VALID_BODY, foodMenuImages: [url] },
        { ...VALID_BODY, coverImage: url },
      ]) {
        const { POST, create } = await loadRouteWith(makeLoginAttemptStore());
        const res = await POST(postRequest(body));
        expect(res.status).toBe(400);
        const json = await res.json();
        expect(json.error).toContain('did not upload properly');
        expect(create).not.toHaveBeenCalled();
      }
    });
  }

  test('our own uploads go through', async () => {
    const { POST, create } = await loadRouteWith(makeLoginAttemptStore());
    const res = await POST(postRequest({ ...VALID_BODY, foodMenuImages: [ownPhoto('menu-1')] }));
    expect(res.status).toBe(201);
    expect(create).toHaveBeenCalledTimes(1);
  });
});
