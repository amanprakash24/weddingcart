import { revalidatePath } from 'next/cache';
import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/auth/session';
import { handleApiError } from '@/lib/errors';
import { venueScoped } from '@/lib/ownership/venueEntry';
import { readJsonBody } from '@/lib/readJsonBody';
import { vendorListingService, type NowAction } from '@/services/vendorProfileVersion.service';

// POST /api/vendor-os/listing/now — take something off the public page at once (vendor registration plan, PR 8): hide or show a
// package, show "Contact for a quotation" instead of a category's prices, remove a photo, choose the cover, take a hall off the
// page, remove a room type. Owner or manager; always this business's own listing. Each makes a new profile version.
async function handlePOST(req: NextRequest) {
  try {
    const body = await readJsonBody(req);
    if (!body || typeof body !== 'object' || Array.isArray(body)) return NextResponse.json({ success: false, error: 'Nothing to change.' }, { status: 400 });
    const actor = (await getSession())?.user?.id ?? null;
    const out = await vendorListingService.now(body as NowAction, actor);
    // The public page is cached: show the change at once.
    revalidatePath('/venues/[slug]', 'page');
    revalidatePath('/vendors/[id]', 'page');
    return NextResponse.json({ success: true, data: out }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return handleApiError(err);
  }
}

export const POST = venueScoped(handlePOST, 'settings');
