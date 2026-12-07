/// <reference types="bun-types" />
import { describe, test, expect, mock, beforeEach } from 'bun:test';
import { NextRequest } from 'next/server';
import { Role } from '@/lib/auth/roles';

// The Invoices screen lists every invoice in the company with its amounts — company financials, founder only (21 Nov 2026). Reading
// (list, one) refuses Sales and Operations with 403 and the signed-out with 401. Since PR #288 (6 Dec 2026) the screen is read-only:
// create, edit and delete answer 405 to everyone, the founder included, and touch nothing. Session and services are mocked.
type Session = { user: { id: string; roles: Role[] } } | null;
const session = { current: null as Session };
type AnyFn = (...args: unknown[]) => Promise<unknown>;
const invoice = {
  id: 'inv-1', status: 'SENT', invoiceNumber: 'INV-1', weddingId: null, payments: [], paymentLinks: [], source: { kind: 'LEGACY', label: 'Legacy invoice', detail: '' },
};
const invoiceService = {
  list: mock<AnyFn>(async () => ({ data: [invoice] })),
  getById: mock<AnyFn>(async () => invoice),
};
mock.module('@/lib/auth/session', () => ({
  getSession: mock(async () => session.current),
  requireRole: mock(async () => session.current),
}));
mock.module('@/services/invoice.service', () => ({ invoiceService }));
const list = await import('./route');
const one = await import('./[id]/route');

const ctx = { params: Promise.resolve({ id: 'inv-1' }) };
const req = (method: string, body?: unknown) =>
  new NextRequest('http://localhost/api/invoices', {
    method,
    headers: { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const as = (...roles: Role[]) => {
  session.current = { user: { id: 'u1', roles } };
};

const calls: [string, () => Promise<Response>][] = [
  ['GET list', () => list.GET()],
  ['GET one', () => one.GET(req('GET'), ctx as never)],
];
const writes: [string, () => Promise<Response> | Response][] = [
  ['POST create', () => list.POST()],
  ['PUT edit', () => one.PUT()],
  ['DELETE', () => one.DELETE()],
];

beforeEach(() => {
  session.current = null;
  for (const fn of Object.values(invoiceService)) fn.mockClear();
});

const touched = () => Object.values(invoiceService).some((fn) => fn.mock.calls.length > 0);

describe('Invoices API is founder-only', () => {
  test.each(calls)('%s — signed out → 401, nothing touched', async (_name, call) => {
    const res = await call();
    expect(res.status).toBe(401);
    expect(touched()).toBe(false);
  });

  test.each(calls)('%s — Sales → 403, nothing touched', async (_name, call) => {
    as(Role.SALES);
    const res = await call();
    expect(res.status).toBe(403);
    expect(touched()).toBe(false);
  });

  test.each(calls)('%s — Operations → 403, nothing touched', async (_name, call) => {
    as(Role.OPERATIONS);
    const res = await call();
    expect(res.status).toBe(403);
    expect(touched()).toBe(false);
  });

  test.each(calls)('%s — a vendor or couple → 401', async (_name, call) => {
    as(Role.VENDOR, Role.CUSTOMER);
    const res = await call();
    expect(res.status).toBe(401);
  });

  test.each(calls)('%s — founder → allowed', async (_name, call) => {
    as(Role.SUPER_ADMIN);
    const res = await call();
    expect(res.status).toBeLessThan(300);
    expect(touched()).toBe(true);
  });
});

describe('Invoices API is read-only (PR #288)', () => {
  test.each(writes)('%s — even the founder gets 405 and nothing is touched', async (_name, call) => {
    as(Role.SUPER_ADMIN);
    const res = await call();
    expect(res.status).toBe(405);
    expect(touched()).toBe(false);
  });

  test('the list says where each invoice came from', async () => {
    as(Role.SUPER_ADMIN);
    const body = await (await list.GET()).json();
    expect(body.data[0]).toMatchObject({ _id: 'inv-1', status: 'sent', source: { kind: 'LEGACY' } });
  });
});
