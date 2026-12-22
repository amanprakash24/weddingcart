import { NextRequest, NextResponse } from 'next/server';
import { handleApiError } from '@/lib/errors';
import { venueVendorJobService } from '@/services/venueVendorJob.service';
import { venueScoped } from '@/lib/ownership/venueEntry';

// POST /api/vendor-os/weddings/[id]/vendors/[jobId]/cancel — { reason }: cancel a vendor job of this event, with a reason that is
// kept. Its work order, if issued, is cancelled with it; payments already recorded stay on record. Needs edit_financials.
type Ctx = { params: Promise<{ id: string; jobId: string }> };

async function handlePOST(req: NextRequest, { params }: Ctx) {
  try {
    const { id, jobId } = await params;
    const body = ((await req.json().catch(() => ({}))) ?? {}) as { reason?: unknown };
    return NextResponse.json({ success: true, data: await venueVendorJobService.cancel(id, jobId, body.reason) });
  } catch (err) {
    return handleApiError(err);
  }
}

export const POST = venueScoped(handlePOST, 'edit_financials');
