import { prisma } from '@/lib/prisma';
import { ValidationError } from '@/lib/errors';

// Archive / restore vendors (7 Dec 2026) — the team puts away listings it no longer wants (old samples, duplicates) and can bring
// them back. Archived: off the website, out of every vendor picker, hidden from the Vendors list unless "Archived" is chosen. Nothing
// else changes: its bookings, quotations and login stay as they are.
//
// A vendor still working on a wedding (a booking that is not cancelled, declined or completed) is NOT archived — it is listed back
// with the reason, so a real vendor in use is never hidden by a bulk tick. Restoring makes it a Draft: publishing it again is a
// separate, deliberate step on its Edit page.

const OPEN_BOOKING = { status: { notIn: ['CANCELLED', 'DECLINED', 'COMPLETED'] as ('CANCELLED' | 'DECLINED' | 'COMPLETED')[] } };
const MAX_AT_ONCE = 200;

export type ArchiveAction = 'archive' | 'restore';
export type ArchiveResult = { changed: { id: string; slug: string }[]; skipped: { id: string; name: string; reason: string }[] };

export async function archiveVendors(idsInput: unknown, action: ArchiveAction, db = prisma): Promise<ArchiveResult> {
  const ids = Array.isArray(idsInput) ? [...new Set(idsInput.filter((x): x is string => typeof x === 'string' && x.length > 0))] : [];
  if (ids.length === 0) throw new ValidationError('Choose at least one vendor');
  if (ids.length > MAX_AT_ONCE) throw new ValidationError(`Choose at most ${MAX_AT_ONCE} vendors at a time`);

  const vendors = await db.vendor.findMany({
    where: { id: { in: ids } },
    select: { id: true, name: true, slug: true, status: true, _count: { select: { vendorBookings: { where: OPEN_BOOKING } } } },
  });
  const skipped: ArchiveResult['skipped'] = [];
  const toChange: { id: string; slug: string }[] = [];
  for (const v of vendors) {
    if (action === 'archive') {
      if (v.status === 'ARCHIVED') continue;
      if (v._count.vendorBookings > 0) {
        skipped.push({ id: v.id, name: v.name, reason: `${v._count.vendorBookings} open booking${v._count.vendorBookings === 1 ? '' : 's'} — finish or cancel them first` });
        continue;
      }
    } else if (v.status !== 'ARCHIVED') continue;
    toChange.push({ id: v.id, slug: v.slug });
  }
  if (toChange.length) {
    // Only rows still in the expected state change (a second click, or someone else at the same time, changes nothing twice).
    await db.vendor.updateMany({
      where: { id: { in: toChange.map((v) => v.id) }, status: action === 'archive' ? { not: 'ARCHIVED' } : 'ARCHIVED' },
      data: { status: action === 'archive' ? 'ARCHIVED' : 'DRAFT' },
    });
  }
  return { changed: toChange, skipped };
}
