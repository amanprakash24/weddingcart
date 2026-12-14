/// <reference types="bun-types" />
import { describe, test, expect, mock, beforeEach } from 'bun:test';
import { NextRequest } from 'next/server';
import { Role } from '@/lib/auth/roles';

// A lead is archived, never deleted (6 Dec 2026) — on every path. The older admin screen's DELETE /api/leads/[id] archives through the
// same founder-only service as the CRM; DELETE /api/enquiries/[id] and /api/consultations/[id] are retired (410) and delete nothing.
// Session and service are mocked; the archive itself is covered on a real database in tests-db/lead.delete.test.ts.
type Session = { user: { id: string; roles: Role[] } } | null;
const session = { current: null as Session };
const admin = { yes: true };
const remove = mock(async (_actor: string, _type: string, _id: string) => ({ archived: true as const, name: '9000000002' }));
mock.module('@/lib/auth/session', () => ({ getSession: mock(async () => session.current), requireRole: mock(async () => session.current) }));
mock.module('@/lib/adminAuth', () => ({ requireAdmin: mock(async () => admin.yes) }));
mock.module('@/services/leadDeletion.service', () => ({
  leadDeletionService: { remove, preview: mock(async () => null), restore: mock(async () => null) },
  createLeadDeletionService: mock(() => ({})),
}));
const leads = await import('./route');
const enquiries = await import('../../enquiries/[id]/route');
const consultations = await import('../../consultations/[id]/route');

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const del = (path: string) => new NextRequest(`http://localhost${path}`, { method: 'DELETE' });

beforeEach(() => {
  session.current = null;
  admin.yes = true;
  remove.mockClear();
});

describe('DELETE /api/leads/[id] — archives, founder only', () => {
  test('the founder: archived through the same service as the CRM', async () => {
    session.current = { user: { id: 'f1', roles: [Role.SUPER_ADMIN] } };
    const res = await leads.DELETE(del('/api/leads/l1'), ctx('l1'));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, data: { archived: true, name: '9000000002' } });
    expect(remove).toHaveBeenCalledWith('f1', 'LEAD', 'l1');
  });

  test('another admin or nobody: refused, nothing archived', async () => {
    for (const s of [{ user: { id: 'a1', roles: [Role.SALES, Role.OPERATIONS] } }, null]) {
      session.current = s;
      const res = await leads.DELETE(del('/api/leads/l1'), ctx('l1'));
      expect(res.status).toBe(403);
    }
    expect(remove).not.toHaveBeenCalled();
  });
});

describe('DELETE /api/enquiries/[id] and /api/consultations/[id] — retired', () => {
  test('410 for an admin, pointing to Archive in the CRM; nothing archived or deleted', async () => {
    for (const route of [enquiries, consultations]) {
      const res = await route.DELETE();
      expect(res.status).toBe(410);
      expect((await res.json()).error).toContain('archive it in Leads & Quotes');
    }
    expect(remove).not.toHaveBeenCalled();
  });

  test('401 when not an admin', async () => {
    admin.yes = false;
    for (const route of [enquiries, consultations]) expect((await route.DELETE()).status).toBe(401);
  });
});
