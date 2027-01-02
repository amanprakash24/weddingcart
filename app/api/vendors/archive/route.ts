import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { requireAdmin } from '@/lib/adminAuth';
import { handleApiError } from '@/lib/errors';
import { platformScoped } from '@/lib/ownership/entry';
import { refreshListingPages } from '@/lib/listing/refreshPages';
import { readJsonBody } from '@/lib/readJsonBody';
import { archiveVendors } from '@/services/vendorArchive.service';

// POST /api/vendors/archive { ids: string[], action: 'archive' | 'restore' } — the Vendors list's Archive / Restore, one or many
// (services/vendorArchive.service.ts). The same people who may edit or delete a vendor may archive one. Vendors with open bookings
// are not archived; they come back in `skipped` with the reason.
async function handlePOST(req: NextRequest) {
  if (!(await requireAdmin())) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  try {
    const body = (await readJsonBody(req)) as { ids?: unknown; action?: unknown };
    if (body.action !== 'archive' && body.action !== 'restore') return NextResponse.json({ success: false, error: 'Say archive or restore' }, { status: 400 });
    const result = await archiveVendors(body.ids, body.action);
    // Their public pages stop (or may start) being served at once — best effort, as on the vendor's own route.
    for (const { slug } of result.changed) {
      try {
        revalidatePath(`/vendors/${slug}`);
      } catch (err) {
        console.error(`revalidatePath(/vendors/${slug}) failed:`, err);
      }
    }
    if (result.changed.length) refreshListingPages();
    return NextResponse.json({ success: true, data: { changed: result.changed.length, skipped: result.skipped } });
  } catch (err) {
    return handleApiError(err);
  }
}

// Record ownership: this route works as Shaadi Shopping (lib/ownership/entry.ts).
export const POST = platformScoped(handlePOST);
