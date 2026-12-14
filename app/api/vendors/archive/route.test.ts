/// <reference types="bun-types" />
import { beforeEach, describe, expect, mock, test } from 'bun:test';

// POST /api/vendors/archive — who may archive, what is passed on, and that changed vendors' public pages are refreshed.
const revalidatePath = mock((_: string) => {});
const requireAdmin = mock(async () => true);
const archiveVendors = mock(async (_ids: unknown, _action: string) => ({ changed: [{ id: 'a', slug: 'a-slug' }], skipped: [{ id: 'c', name: 'C', reason: '1 open booking — finish or cancel them first' }] }));

mock.module('@/lib/prisma', () => ({ prisma: {} }));
mock.module('next/cache', () => ({ revalidatePath }));
mock.module('@/lib/adminAuth', () => ({ requireAdmin }));
mock.module('@/services/vendorArchive.service', () => ({ archiveVendors }));

const { POST } = await import('./route');
const call = (body: unknown) =>
  (POST as unknown as (req: Request) => Promise<Response>)(new Request('http://localhost/api/vendors/archive', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }));

beforeEach(() => [revalidatePath, requireAdmin, archiveVendors].forEach((m) => m.mockClear()));

describe('POST /api/vendors/archive', () => {
  test('archives, refreshes the changed vendor pages and reports what was skipped', async () => {
    const res = await call({ ids: ['a', 'c'], action: 'archive' });
    expect(res.status).toBe(200);
    expect(archiveVendors).toHaveBeenCalledWith(['a', 'c'], 'archive');
    expect(revalidatePath).toHaveBeenCalledWith('/vendors/a-slug');
    expect((await res.json()).data).toEqual({ changed: 1, skipped: [{ id: 'c', name: 'C', reason: '1 open booking — finish or cancel them first' }] });
  });

  test('an unknown action is refused before anything is read', async () => {
    expect((await call({ ids: ['a'], action: 'delete' })).status).toBe(400);
    expect(archiveVendors).not.toHaveBeenCalled();
  });

  test('not on the team: 401, nothing changed', async () => {
    requireAdmin.mockImplementationOnce(async () => false);
    expect((await call({ ids: ['a'], action: 'archive' })).status).toBe(401);
    expect(archiveVendors).not.toHaveBeenCalled();
  });
});
