/// <reference types="bun-types" />
import { describe, expect, mock, test } from 'bun:test';

mock.module('@/lib/prisma', () => ({ prisma: {} }));
const { archiveVendors } = await import('./vendorArchive.service');

type Row = { id: string; name: string; slug: string; status: string; _count: { vendorBookings: number } };
const fakeDb = (rows: Row[]) => {
  const updateMany = mock(async (_: unknown) => ({ count: 0 }));
  return { db: { vendor: { findMany: mock(async () => rows), updateMany } } as never, updateMany };
};
const v = (id: string, status: string, open = 0): Row => ({ id, name: `Vendor ${id}`, slug: `v-${id}`, status, _count: { vendorBookings: open } });

describe('archive / restore vendors', () => {
  test('archives vendors with no open booking; one still working on a wedding is skipped with the reason', async () => {
    const { db, updateMany } = fakeDb([v('a', 'DRAFT'), v('b', 'PUBLISHED'), v('c', 'PUBLISHED', 2), v('d', 'ARCHIVED')]);
    const r = await archiveVendors(['a', 'b', 'c', 'd'], 'archive', db);
    expect(r.changed.map((x) => x.id)).toEqual(['a', 'b']);
    expect(r.skipped).toEqual([{ id: 'c', name: 'Vendor c', reason: '2 open bookings — finish or cancel them first' }]);
    expect(updateMany).toHaveBeenCalledWith({ where: { id: { in: ['a', 'b'] }, status: { not: 'ARCHIVED' } }, data: { status: 'ARCHIVED' } });
  });

  test('restore brings only archived vendors back, as Draft', async () => {
    const { db, updateMany } = fakeDb([v('a', 'ARCHIVED'), v('b', 'PUBLISHED')]);
    const r = await archiveVendors(['a', 'b'], 'restore', db);
    expect(r.changed.map((x) => x.id)).toEqual(['a']);
    expect(updateMany).toHaveBeenCalledWith({ where: { id: { in: ['a'] }, status: 'ARCHIVED' }, data: { status: 'DRAFT' } });
  });

  test('nothing to change: no write at all', async () => {
    const { db, updateMany } = fakeDb([v('a', 'ARCHIVED')]);
    expect((await archiveVendors(['a'], 'archive', db)).changed).toEqual([]);
    expect(updateMany).not.toHaveBeenCalled();
  });

  test('refuses an empty or oversized choice', async () => {
    const { db } = fakeDb([]);
    await expect(archiveVendors([], 'archive', db)).rejects.toThrow(/at least one/);
    await expect(archiveVendors('a', 'archive', db)).rejects.toThrow(/at least one/);
    await expect(archiveVendors(Array.from({ length: 201 }, (_, i) => `id${i}`), 'archive', db)).rejects.toThrow(/at most 200/);
  });
});
