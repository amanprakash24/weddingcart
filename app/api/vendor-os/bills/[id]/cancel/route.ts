import { NextRequest, NextResponse } from 'next/server';
import { handleApiError } from '@/lib/errors';
import { venueBillService } from '@/services/venueBill.service';
import { venueScoped } from '@/lib/ownership/venueEntry';

// POST /api/vendor-os/bills/[id]/cancel — { reason }: a bill entered by mistake, or not owed after all. Only while nothing is
// paid on it; kept, marked cancelled, with who and why. Venue-scoped. Needs edit_financials.
async function handlePOST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const body = (await req.json().catch(() => ({}))) ?? {};
    const result = await venueBillService.cancel((await params).id, body.reason);
    if ('errors' in result) return NextResponse.json({ success: false, error: result.errors.reason, fieldErrors: result.errors }, { status: 400 });
    return NextResponse.json({ success: true, data: result });
  } catch (err) {
    return handleApiError(err);
  }
}

export const POST = venueScoped(handlePOST, 'edit_financials');
