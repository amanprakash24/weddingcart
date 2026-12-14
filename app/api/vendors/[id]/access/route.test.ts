/// <reference types="bun-types" />
import { beforeEach, describe, expect, mock, test } from 'bun:test';

// POST /api/vendors/[id]/access — who may give a vendor Vivah OS access. The service is faked (tests-db/vendor.access covers it on a
// real database); checked here: signed out → 401, anyone but the founder → 403, the founder's id and the typed mobile are passed on,
// and the answer (with the one-time code) is never cached.
let roles: string[] | null = ['SUPER_ADMIN'];
const giveVendorAccess = mock(async (_vendorId: string, mobile: unknown, _by: string) => ({ mobile: String(mobile), code: '482913', keptOwnCode: false, businessReady: true }));

mock.module('@/lib/prisma', () => ({ prisma: {} }));
mock.module('@/lib/auth/session', () => ({
  requireRole: mock(async () => null),
  getSession: mock(async () => (roles ? { user: { id: 'admin-1', roles } } : null)),
}));
mock.module('@/services/vendorAccess.service', () => ({ giveVendorAccess }));

const { POST } = await import('./route');
const call = (body: unknown = { mobile: '9000000001' }) =>
  (POST as unknown as (req: Request, ctx: { params: Promise<{ id: string }> }) => Promise<Response>)(
    new Request('http://localhost/api/vendors/v1/access', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    { params: Promise.resolve({ id: 'v1' }) }
  );

beforeEach(() => {
  roles = ['SUPER_ADMIN'];
  giveVendorAccess.mockClear();
});

describe('POST /api/vendors/[id]/access', () => {
  test('the founder: the service gets the vendor, the mobile and who did it; the code comes back once, never cached', async () => {
    const res = await call();
    expect(res.status).toBe(200);
    expect(giveVendorAccess).toHaveBeenCalledWith('v1', '9000000001', 'admin-1');
    expect((await res.json()).data).toMatchObject({ code: '482913', mobile: '9000000001' });
    expect(res.headers.get('cache-control')).toBe('no-store');
  });

  test('signed out: 401, nothing given', async () => {
    roles = null;
    expect((await call()).status).toBe(401);
    expect(giveVendorAccess).not.toHaveBeenCalled();
  });

  test('the rest of the team: 403, nothing given', async () => {
    for (const r of [['SALES'], ['OPERATIONS'], ['ADMIN'], ['VENDOR'], []]) {
      roles = r;
      expect((await call()).status).toBe(403);
    }
    expect(giveVendorAccess).not.toHaveBeenCalled();
  });
});
