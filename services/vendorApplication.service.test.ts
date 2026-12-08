/// <reference types="bun-types" />
import { describe, test, expect, mock } from 'bun:test';

// Mocks at the repository boundary (not @/lib/prisma directly) — matching services/stats.service.test.ts's
// own approach for this exact repository. Bun's mock.module registrations are global across the whole test
// run, not scoped per file; stats.service.test.ts also mocks '@/repositories/vendorApplication.repository'
// with a narrower shape, so re-registering the full mock here, right before each dynamic import, is what
// keeps this file correct regardless of test run order — not a workaround, the same pattern already in use.
// Scoped to the new capability-copy-on-approval logic (provisionVendorCapabilities) added to
// vendorApplicationService.updateStatus, not a full re-test of the pre-existing account-provisioning flow.
function fakeApplication(overrides: Record<string, unknown> = {}) {
  return {
    id: 'app-1',
    status: 'NEW',
    vendorId: null,
    ownerPhone: '9876543210',
    categoryId: 'cat-1',
    category: { slug: 'photography', name: 'Photography' },
    businessName: 'Royal Wedding Photography',
    capabilities: [] as string[],
    ...overrides,
  };
}

// One registration photo as the approval reads it (PR 2).
function approvedPhoto(url: string, overrides: Record<string, unknown> = {}) {
  return { id: url, kind: 'PHOTO', url, position: 1, status: 'APPROVED', isCover: true, ...overrides };
}

type ExistingUser = { id: string; phone: string; loginCodeHash: string | null; roles: { role: string }[]; vendorProfile: { vendorId: string } | null };

function makeMocks(
  application: ReturnType<typeof fakeApplication>,
  existingUser: ExistingUser | null = null,
  { claimCount = 1, lastArchive = null as { fromStatus: string | null } | null, media = [approvedPhoto('https://res.cloudinary.com/c/image/upload/v1/shaadishopping/vendor-onboarding/a.jpg')] as unknown[] } = {},
) {
  const vendorCapabilityCreateMany = mock(async (args: { data: unknown[] }) => ({ count: args.data.length }));
  const userFindUnique = mock(async () => existingUser);
  const userCreate = mock(async () => ({ id: 'user-1' }));
  const userUpdate = mock(async (args: { where: { id: string }; data: { loginCodeHash: string; loginCodeSetAt: Date } }) => args);
  const userRoleUpsert = mock(async () => ({}));
  const vendorProfileCreate = mock(async () => ({}));

  // The status change is claimed with a conditional update; claimCount 0 = someone else changed it first.
  const vendorApplicationUpdateMany = mock(async () => ({ count: claimCount }));
  const eventCreate = mock(async (args: { data: Record<string, unknown> }) => args.data);
  const eventFindFirst = mock(async () => lastArchive);
  const businessFindUnique = mock(async (): Promise<{ id: string; kind: 'VENDOR' } | null> => null);
  const businessCreate = mock(async () => ({ id: 'business-1', kind: 'VENDOR' as const }));

  const tx = {
    user: { findUnique: userFindUnique, create: userCreate, update: userUpdate },
    userRole: { upsert: userRoleUpsert },
    vendorProfile: { create: vendorProfileCreate },
    vendorCapability: { createMany: vendorCapabilityCreateMany },
    vendorApplication: { updateMany: vendorApplicationUpdateMany },
    vendorApplicationEvent: { create: eventCreate, findFirst: eventFindFirst },
    vendorApplicationMedia: { findMany: mock(async () => media) },
    // The listing's one business, made at approval (PR 5).
    business: { findUnique: businessFindUnique, create: businessCreate },
    // Version 1 of the new listing's public profile (PR 8): the row lock and the snapshot query, then the version row.
    $queryRaw: mock(async () => [{ id: 'vendor-1', snapshot: { vendor: {} } }]),
    vendorProfileVersion: { findFirst: mock(async () => null), create: mock(async () => ({})) },
    vendor: { update: mock(async () => ({})) },
  };

  const prismaMock = { $transaction: mock(async (fn: (transactionClient: typeof tx) => Promise<unknown>) => fn(tx)) };

  const vendorApplicationRepository = {
    findById: mock(async () => application),
    update: mock(async (id: string, data: Record<string, unknown>) => ({ ...application, ...data })),
  };
  const vendorRepository = { create: mock(async () => ({ id: 'vendor-1' })) };

  return { prismaMock, vendorApplicationRepository, vendorRepository, vendorCapabilityCreateMany, vendorCreate: vendorRepository.create, vendorProfileCreate, userUpdate, userFindUnique, vendorApplicationUpdateMany, eventCreate, businessFindUnique, businessCreate };
}

async function loadServiceWith(mocks: ReturnType<typeof makeMocks>) {
  mock.module('@/lib/prisma', () => ({ prisma: mocks.prismaMock }));
  mock.module('@/repositories/vendorApplication.repository', () => ({ vendorApplicationRepository: mocks.vendorApplicationRepository }));
  mock.module('@/repositories/vendor.repository', () => ({ vendorRepository: mocks.vendorRepository }));
  const { vendorApplicationService } = await import('./vendorApplication.service');
  return vendorApplicationService;
}

describe('vendorApplicationService.updateStatus — capability copy on approval', () => {
  test('approving an application with selected capabilities creates the matching VendorCapability rows', async () => {
    const application = fakeApplication({ capabilities: ['HALDI', 'SANGEET'] });
    const mocks = makeMocks(application);
    const service = await loadServiceWith(mocks);

    await service.updateStatus('app-1', { to: 'APPROVED' }, null);

    expect(mocks.vendorCapabilityCreateMany).toHaveBeenCalledTimes(1);
    const [args] = mocks.vendorCapabilityCreateMany.mock.calls[0] as [{ data: { vendorId: string; function: string }[]; skipDuplicates: boolean }];
    expect(args.data).toEqual([
      { vendorId: 'vendor-1', function: 'HALDI' },
      { vendorId: 'vendor-1', function: 'SANGEET' },
    ]);
    expect(args.skipDuplicates).toBe(true);
    // PR 5: the listing's Vivah OS business is made by approval, once, linked to the new listing.
    expect(mocks.businessCreate).toHaveBeenCalledTimes(1);
    expect((mocks.businessCreate.mock.calls[0] as unknown as [{ data: { vendorId: string; kind: string } }])[0].data).toMatchObject({ vendorId: 'vendor-1', kind: 'VENDOR' });
  });

  test('approving an application with no capabilities selected does not call createMany at all', async () => {
    const application = fakeApplication({ capabilities: [] });
    const mocks = makeMocks(application);
    const service = await loadServiceWith(mocks);

    await service.updateStatus('app-1', { to: 'APPROVED' }, null);

    expect(mocks.vendorCapabilityCreateMany).not.toHaveBeenCalled();
  });

  test('a non-approval status change never provisions a vendor or capabilities', async () => {
    const application = fakeApplication({ capabilities: ['HALDI'] });
    const mocks = makeMocks(application);
    const service = await loadServiceWith(mocks);

    await service.updateStatus('app-1', { to: 'REJECTED', reason: 'Not a real venue' }, null);

    expect(mocks.vendorCreate).not.toHaveBeenCalled();
    expect(mocks.vendorCapabilityCreateMany).not.toHaveBeenCalled();
  });

  test('re-approving an approved application is refused and provisions nothing', async () => {
    const application = fakeApplication({ status: 'APPROVED', vendorId: 'vendor-1', capabilities: ['HALDI'] });
    const mocks = makeMocks(application);
    const service = await loadServiceWith(mocks);

    await expect(service.updateStatus('app-1', { to: 'APPROVED' }, null)).rejects.toThrow('already approved');

    expect(mocks.vendorCapabilityCreateMany).not.toHaveBeenCalled();
    expect(mocks.vendorApplicationUpdateMany).not.toHaveBeenCalled();
  });

  test('a restored application that already has its listing is approved again without a second listing', async () => {
    const application = fakeApplication({ status: 'ON_HOLD', vendorId: 'vendor-1', capabilities: ['HALDI'] });
    const mocks = makeMocks(application);
    await (await loadServiceWith(mocks)).updateStatus('app-1', { to: 'APPROVED' }, null);
    expect(mocks.vendorCreate).not.toHaveBeenCalled();
    expect(mocks.vendorCapabilityCreateMany).not.toHaveBeenCalled();
  });
});

describe('vendorApplicationService.updateStatus — the vendor’s first login code', () => {
  test('the first approval issues a 6-digit code, hands it back once, and stores only its hash on the new login', async () => {
    const mocks = makeMocks(fakeApplication());
    const service = await loadServiceWith(mocks);

    const result = await service.updateStatus('app-1', { to: 'APPROVED' }, null);

    expect(result?.issuedLoginCode).toMatch(/^\d{6}$/);
    // The owner link carries no code any more; the code is the person's.
    expect((mocks.vendorProfileCreate.mock.calls[0] as unknown as [{ data: Record<string, unknown> }])[0].data).toEqual({ userId: 'user-1', vendorId: 'vendor-1' });
    const [args] = mocks.userUpdate.mock.calls[0] as unknown as [{ where: { id: string }; data: { loginCodeHash: string; loginCodeSetAt: Date } }];
    expect(args.where).toEqual({ id: 'user-1' });
    expect(args.data.loginCodeSetAt).toBeInstanceOf(Date);
    expect(args.data.loginCodeHash).toMatch(/^\$2[aby]\$/); // a bcrypt hash …
    expect(args.data.loginCodeHash).not.toContain(result!.issuedLoginCode!); // … never the code itself
    const bcrypt = (await import('bcryptjs')).default;
    expect(await bcrypt.compare(result!.issuedLoginCode!, args.data.loginCodeHash)).toBe(true);
  });

  // A registration can be typed with ANY mobile number. If approving it replaced that number's code and showed the new one to
  // the approver, a registration would be a way to take over someone else's login.
  test('a mobile number that already has a login code keeps it: nothing is replaced, nothing is shown', async () => {
    const owner: ExistingUser = { id: 'user-9', phone: '9876543210', loginCodeHash: 'existing-hash', roles: [{ role: 'VENDOR' }], vendorProfile: null };
    const mocks = makeMocks(fakeApplication(), owner);
    const result = await (await loadServiceWith(mocks)).updateStatus('app-1', { to: 'APPROVED' }, null);

    expect(result?.issuedLoginCode).toBeUndefined();
    expect(result?.existingLogin).toBe(true);
    expect(mocks.userUpdate).not.toHaveBeenCalled();
    // They still become this vendor's owner — with the sign-in they already have.
    expect((mocks.vendorProfileCreate.mock.calls[0] as unknown as [{ data: Record<string, unknown> }])[0].data).toEqual({ userId: 'user-9', vendorId: 'vendor-1' });
  });

  test('a mobile number that belongs to Shaadi Shopping’s own team is never given a code by an approval — even if it has none', async () => {
    for (const role of ['SUPER_ADMIN', 'SALES', 'OPERATIONS']) {
      const teamMember: ExistingUser = { id: 'user-9', phone: '9876543210', loginCodeHash: null, roles: [{ role }], vendorProfile: null };
      const mocks = makeMocks(fakeApplication(), teamMember);
      const result = await (await loadServiceWith(mocks)).updateStatus('app-1', { to: 'APPROVED' }, null);
      expect(result?.issuedLoginCode).toBeUndefined();
      expect(result?.existingLogin).toBe(true);
      expect(mocks.userUpdate).not.toHaveBeenCalled();
    }
  });

  test('rejecting, or saving an already-approved application again, issues no code', async () => {
    const rejected = await (await loadServiceWith(makeMocks(fakeApplication()))).updateStatus('app-1', { to: 'REJECTED', reason: 'Not a real venue' }, null);
    expect(rejected && 'issuedLoginCode' in rejected ? rejected.issuedLoginCode : undefined).toBeUndefined();

    const mocks = makeMocks(fakeApplication({ status: 'APPROVED', vendorId: 'vendor-1' }));
    await expect((await loadServiceWith(mocks)).updateStatus('app-1', { to: 'APPROVED' }, null)).rejects.toThrow('already approved');
    expect(mocks.vendorProfileCreate).not.toHaveBeenCalled();
    expect(mocks.userUpdate).not.toHaveBeenCalled();
  });
});

describe('vendorApplicationService — review history (PR 1, 8 Dec 2026)', () => {
  test('every status change writes one history row in the same transaction, with who did it and why', async () => {
    const mocks = makeMocks(fakeApplication(), { id: 'admin-1', phone: '9000000001', loginCodeHash: 'h', roles: [{ role: 'SALES' }], vendorProfile: null });
    // The actor lookup reads the user's name; this mock user has none, so the team's name is used.
    await (await loadServiceWith(mocks)).updateStatus('app-1', { to: 'REJECTED', reason: '  Photos are   not theirs ' }, 'admin-1');

    expect(mocks.vendorApplicationUpdateMany).toHaveBeenCalledWith({ where: { id: 'app-1', status: 'NEW' }, data: { status: 'REJECTED' } });
    expect(mocks.eventCreate).toHaveBeenCalledTimes(1);
    const [args] = mocks.eventCreate.mock.calls[0] as unknown as [{ data: Record<string, unknown> }];
    expect(args.data).toEqual({
      applicationId: 'app-1', kind: 'STATUS', fromStatus: 'NEW', toStatus: 'REJECTED',
      reason: 'Photos are not theirs', message: null, actorId: 'admin-1', actorName: 'Shaadi Shopping team',
    });
  });

  test('request info keeps the message for the vendor in the history', async () => {
    const mocks = makeMocks(fakeApplication());
    const message = 'Please add the hall capacity and two more photos.';
    await (await loadServiceWith(mocks)).updateStatus('app-1', { to: 'INFO_NEEDED', message }, null);
    const [args] = mocks.eventCreate.mock.calls[0] as unknown as [{ data: Record<string, unknown> }];
    expect(args.data).toMatchObject({ toStatus: 'INFO_NEEDED', message, reason: null });
  });

  test('a reject or archive without a reason is refused before anything is written', async () => {
    for (const to of ['REJECTED', 'ARCHIVED'] as const) {
      const mocks = makeMocks(fakeApplication());
      await expect((await loadServiceWith(mocks)).updateStatus('app-1', { to }, 'admin-1')).rejects.toThrow('Please give a reason');
      expect(mocks.prismaMock.$transaction).not.toHaveBeenCalled();
      expect(mocks.eventCreate).not.toHaveBeenCalled();
    }
  });

  test('when someone else changed the application first, the change is refused and approval creates no listing', async () => {
    const mocks = makeMocks(fakeApplication(), null, { claimCount: 0 });
    await expect((await loadServiceWith(mocks)).updateStatus('app-1', { to: 'APPROVED' }, 'admin-1')).rejects.toThrow('Someone else changed this application');
    expect(mocks.vendorCreate).not.toHaveBeenCalled();
    expect(mocks.eventCreate).not.toHaveBeenCalled();
  });

  test('archiving an approved application leaves its listing alone', async () => {
    const mocks = makeMocks(fakeApplication({ status: 'APPROVED', vendorId: 'vendor-1' }));
    await (await loadServiceWith(mocks)).updateStatus('app-1', { to: 'ARCHIVED', reason: 'Duplicate registration' }, 'admin-1');
    expect(mocks.vendorCreate).not.toHaveBeenCalled();
    expect(mocks.vendorApplicationRepository.update).not.toHaveBeenCalled();
    expect(mocks.vendorApplicationUpdateMany).toHaveBeenCalledWith({ where: { id: 'app-1', status: 'APPROVED' }, data: { status: 'ARCHIVED' } });
  });
});

describe('vendorApplicationService.restore — the founder only', () => {
  const founder: ExistingUser = { id: 'founder-1', phone: '9000000002', loginCodeHash: 'h', roles: [{ role: 'SUPER_ADMIN' }], vendorProfile: null };

  test('brings an archived application back to where it was archived from, and records it', async () => {
    const mocks = makeMocks(fakeApplication({ status: 'ARCHIVED' }), founder, { lastArchive: { fromStatus: 'ON_HOLD' } });
    await (await loadServiceWith(mocks)).restore('app-1', 'founder-1');
    expect(mocks.vendorApplicationUpdateMany).toHaveBeenCalledWith({ where: { id: 'app-1', status: 'ARCHIVED' }, data: { status: 'ON_HOLD' } });
    const [args] = mocks.eventCreate.mock.calls[0] as unknown as [{ data: Record<string, unknown> }];
    expect(args.data).toMatchObject({ kind: 'RESTORED', fromStatus: 'ARCHIVED', toStatus: 'ON_HOLD', actorId: 'founder-1' });
  });

  test('an application archived before history existed goes back to New', async () => {
    const mocks = makeMocks(fakeApplication({ status: 'ARCHIVED' }), founder, { lastArchive: null });
    await (await loadServiceWith(mocks)).restore('app-1', 'founder-1');
    expect(mocks.vendorApplicationUpdateMany).toHaveBeenCalledWith({ where: { id: 'app-1', status: 'ARCHIVED' }, data: { status: 'NEW' } });
  });

  test('anyone who is not a founder in the database is refused, even past the route', async () => {
    const sales: ExistingUser = { ...founder, id: 'sales-1', roles: [{ role: 'SALES' }] };
    const mocks = makeMocks(fakeApplication({ status: 'ARCHIVED' }), sales, { lastArchive: { fromStatus: 'NEW' } });
    await expect((await loadServiceWith(mocks)).restore('app-1', 'sales-1')).rejects.toThrow('Only the founder');
    expect(mocks.vendorApplicationUpdateMany).not.toHaveBeenCalled();
  });

  test('an application that is not archived cannot be restored', async () => {
    const mocks = makeMocks(fakeApplication({ status: 'REJECTED' }), founder);
    await expect((await loadServiceWith(mocks)).restore('app-1', 'founder-1')).rejects.toThrow('Only an archived application');
  });
});

describe('vendorApplicationService.updateStatus — only approved media are published (PR 2, 8 Dec 2026)', () => {
  const up = (n: string) => `https://res.cloudinary.com/c/image/upload/v1/shaadishopping/vendor-onboarding/${n}.jpg`;
  const tour = 'https://res.cloudinary.com/c/video/upload/v1/shaadishopping/vendor-onboarding/tour.mp4';

  test('the listing gets the approved photos, the cover first, and the video only if approved', async () => {
    const media = [
      approvedPhoto(up('a'), { position: 1, isCover: false, status: 'REJECTED' }),
      approvedPhoto(up('b'), { position: 2, isCover: false }),
      approvedPhoto(up('c'), { position: 3, isCover: true }),
      { id: 'v', kind: 'VIDEO', url: tour, position: 0, status: 'REJECTED', isCover: false },
      { id: 'm', kind: 'MENU', url: up('menu'), position: 1, status: 'PENDING', isCover: false },
    ];
    const mocks = makeMocks(fakeApplication(), null, { media });
    const service = await loadServiceWith(mocks);
    await service.updateStatus('app-1', { to: 'APPROVED' }, null);
    const [data] = mocks.vendorCreate.mock.calls[0] as unknown as [Record<string, unknown>];
    expect(data.image).toBe(up('c'));
    expect(data.images).toEqual([up('c'), up('b')]);
    expect(data).not.toHaveProperty('virtualTourVideo');
  });

  test('an approved video becomes the listing video', async () => {
    const mocks = makeMocks(fakeApplication(), null, { media: [approvedPhoto(up('a')), { id: 'v', kind: 'VIDEO', url: tour, position: 0, status: 'APPROVED', isCover: false }] });
    const service = await loadServiceWith(mocks);
    await service.updateStatus('app-1', { to: 'APPROVED' }, null);
    expect((mocks.vendorCreate.mock.calls[0] as unknown as [Record<string, unknown>])[0].virtualTourVideo).toBe(tour);
  });

  test('approval is refused while a photo is waiting, and when no photo is approved: no listing, the whole change rolls back', async () => {
    for (const media of [[approvedPhoto(up('a')), approvedPhoto(up('b'), { status: 'PENDING', isCover: false })], [approvedPhoto(up('a'), { status: 'REJECTED' })], []]) {
      const mocks = makeMocks(fakeApplication(), null, { media });
      const service = await loadServiceWith(mocks);
      await expect(service.updateStatus('app-1', { to: 'APPROVED' }, null)).rejects.toThrow(/still waiting|at least one photo/);
      expect(mocks.vendorCreate).not.toHaveBeenCalled();
    }
  });
});
