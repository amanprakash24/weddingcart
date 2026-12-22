import { NextRequest, NextResponse } from 'next/server';
import { handleApiError } from '@/lib/errors';
import { venueVendorJobService } from '@/services/venueVendorJob.service';
import { venueScoped } from '@/lib/ownership/venueEntry';

// POST /api/vendor-os/weddings/[id]/vendors/[jobId]/check — "Work checked": the venue verified the vendor's work, so the final
// payment can be made. Needs edit_financials.
type Ctx = { params: Promise<{ id: string; jobId: string }> };

async function handlePOST(_req: NextRequest, { params }: Ctx) {
  try {
    const { id, jobId } = await params;
    return NextResponse.json({ success: true, data: await venueVendorJobService.checkWork(id, jobId) });
  } catch (err) {
    return handleApiError(err);
  }
}

export const POST = venueScoped(handlePOST, 'edit_financials');
