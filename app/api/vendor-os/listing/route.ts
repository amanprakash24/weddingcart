import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/auth/session';
import { handleApiError } from '@/lib/errors';
import { MEMBER, venueScoped } from '@/lib/ownership/venueEntry';
import { readJsonBody } from '@/lib/readJsonBody';
import { vendorListingService } from '@/services/vendorProfileVersion.service';
import type { UpdateInput } from '@/lib/vendorProfile/update';

// GET / POST /api/vendor-os/listing — "Your public listing" in Vendor OS (vendor registration plan, PR 8). GET: what couples see
// now and the changes waiting for review. POST: send a change for review (owner or manager). Always this business's own listing.
const noStore = { 'Cache-Control': 'no-store' };

async function handleGET() {
  try {
    return NextResponse.json({ success: true, data: await vendorListingService.get() }, { headers: noStore });
  } catch (err) {
    return handleApiError(err);
  }
}

async function handlePOST(req: NextRequest) {
  try {
    const body = await readJsonBody(req);
    if (!body || typeof body !== 'object' || Array.isArray(body)) return NextResponse.json({ success: false, error: 'Nothing to send.' }, { status: 400, headers: noStore });
    const actor = (await getSession())?.user?.id ?? null;
    return NextResponse.json({ success: true, data: await vendorListingService.submit(body as UpdateInput, actor) }, { status: 201, headers: noStore });
  } catch (err) {
    return handleApiError(err);
  }
}

export const GET = venueScoped(handleGET, MEMBER);
export const POST = venueScoped(handlePOST, 'settings');
