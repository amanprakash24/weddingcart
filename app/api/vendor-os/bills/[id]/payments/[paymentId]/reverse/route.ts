import { NextRequest, NextResponse } from 'next/server';
import { handleApiError } from '@/lib/errors';
import { venueBillService } from '@/services/venueBill.service';
import { venueScoped } from '@/lib/ownership/venueEntry';

// POST /api/vendor-os/bills/[id]/payments/[paymentId]/reverse — { reason }: a wrong payment is reversed, never deleted. It stays
// listed, struck through, and the bill owes that amount again. Venue-scoped. Needs edit_financials.
async function handlePOST(req: NextRequest, { params }: { params: Promise<{ id: string; paymentId: string }> }) {
  try {
    const body = (await req.json().catch(() => ({}))) ?? {};
    const { id, paymentId } = await params;
    const result = await venueBillService.reversePayment(id, paymentId, body.reason);
    if ('errors' in result) return NextResponse.json({ success: false, error: result.errors.reason, fieldErrors: result.errors }, { status: 400 });
    return NextResponse.json({ success: true, data: result });
  } catch (err) {
    return handleApiError(err);
  }
}

export const POST = venueScoped(handlePOST, 'edit_financials');
