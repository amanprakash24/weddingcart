import { NextRequest, NextResponse } from 'next/server';
import { handleApiError } from '@/lib/errors';
import { venueVendorJobService } from '@/services/venueVendorJob.service';
import { venueScoped } from '@/lib/ownership/venueEntry';

// POST /api/vendor-os/weddings/[id]/vendor-payments/[paymentId]/reverse — { reason }: a wrong payment entry is reversed, never
// deleted — it stays struck through with who and why. Needs edit_financials.
type Ctx = { params: Promise<{ id: string; paymentId: string }> };

async function handlePOST(req: NextRequest, { params }: Ctx) {
  try {
    const { id, paymentId } = await params;
    const b = ((await req.json().catch(() => ({}))) ?? {}) as { reason?: unknown };
    return NextResponse.json({ success: true, data: await venueVendorJobService.reversePayment(id, paymentId, b.reason) });
  } catch (err) {
    return handleApiError(err);
  }
}

export const POST = venueScoped(handlePOST, 'edit_financials');
