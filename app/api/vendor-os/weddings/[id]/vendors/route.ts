import { NextRequest, NextResponse } from 'next/server';
import { handleApiError } from '@/lib/errors';
import { venueVendorJobService } from '@/services/venueVendorJob.service';
import { venueScoped } from '@/lib/ownership/venueEntry';

// GET  /api/vendor-os/weddings/[id]/vendors — the Vivah OS vendors booked for this event, what each is paid and where it stands.
//      Needs view_financials (the amounts are the venue's money).
// POST /api/vendor-os/weddings/[id]/vendors — { vendorId, weddingEventId?, service, description?, pay, charge? }: book a vendor. The
//      vendor confirms in their own app; that issues the work order. Needs edit_financials.
// Venue-scoped: another business's event is simply not found (venue → vendor jobs, 22 Dec 2026).
type Ctx = { params: Promise<{ id: string }> };

async function handleGET(_req: NextRequest, { params }: Ctx) {
  try {
    return NextResponse.json({ success: true, data: await venueVendorJobService.list((await params).id) }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return handleApiError(err);
  }
}

async function handlePOST(req: NextRequest, { params }: Ctx) {
  try {
    const body = ((await req.json().catch(() => ({}))) ?? {}) as Record<string, unknown>;
    const result = await venueVendorJobService.add((await params).id, body);
    if ('errors' in result) return NextResponse.json({ success: false, error: 'Please check the highlighted fields', fieldErrors: result.errors }, { status: 400 });
    return NextResponse.json({ success: true, data: result.data }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}

export const GET = venueScoped(handleGET, 'view_financials');
export const POST = venueScoped(handlePOST, 'edit_financials');
