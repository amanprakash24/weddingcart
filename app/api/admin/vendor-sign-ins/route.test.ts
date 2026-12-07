/// <reference types="bun-types" />
import { beforeEach, describe, expect, mock, test } from 'bun:test';

// GET /api/admin/vendor-sign-ins — who may see the founder's vendor sign-in list. The service is faked (tests-db/vendor.sign-ins
// covers what it returns on a real database); checked here: signed out → 401, anyone but the founder → 403, never cached.
let roles: string[] | null = ['SUPER_ADMIN'];
const listVendorSignIns = mock(async () => [{ vendorId: 'v1', name: 'A', slug: 'a', city: 'Patna', category: 'Venues', listed: true, login: null, teamCount: 0 }]);

mock.module('@/lib/prisma', () => ({ prisma: {} }));
mock.module('@/lib/auth/session', () => ({
  requireRole: mock(async () => null),
  getSession: mock(async () => (roles ? { user: { id: 'admin-1', roles } } : null)),
}));
mock.module('@/services/vendorSignIns.service', () => ({ listVendorSignIns }));

const { GET } = await import('./route');
const call = () => (GET as unknown as () => Promise<Response>)();

beforeEach(() => {
  roles = ['SUPER_ADMIN'];
  listVendorSignIns.mockClear();
});

describe('GET /api/admin/vendor-sign-ins', () => {
  test('the founder gets the list, never cached', async () => {
    const res = await call();
    expect(res.status).toBe(200);
    expect((await res.json()).data).toHaveLength(1);
    expect(res.headers.get('cache-control')).toBe('no-store');
  });

  test('signed out: 401, nothing read', async () => {
    roles = null;
    expect((await call()).status).toBe(401);
    expect(listVendorSignIns).not.toHaveBeenCalled();
  });

  test('the rest of the team (sales, operations): 403, nothing read', async () => {
    for (const r of [['SALES'], ['OPERATIONS'], ['VENDOR'], []]) {
      roles = r;
      expect((await call()).status).toBe(403);
    }
    expect(listVendorSignIns).not.toHaveBeenCalled();
  });
});
