import { NextRequest, NextResponse } from 'next/server';
import { handleApiError } from '@/lib/errors';
import { venueVendorJobService } from '@/services/venueVendorJob.service';
import { venueScoped } from '@/lib/ownership/venueEntry';

// POST /api/vendor-os/weddings/[id]/vendors/[jobId]/payments — { amount, paidOn, method, reference?, note?, finalOverrideReason? }:
// a payment to the vendor, in parts against their invoice. Never more than is left; the final payment waits for "Work checked" (or
// a reason to pay now). Needs edit_financials.
type Ctx = { params: Promise<{ id: string; jobId: string }> };

async function handlePOST(req: NextRequest, { params }: Ctx) {
  try {
    const { id, jobId } = await params;
    const b = ((await req.json().catch(() => ({}))) ?? {}) as Record<string, unknown>;
    const data = await venueVendorJobService.pay(id, jobId, { amount: b.amount, paidOn: b.paidOn, method: b.method, reference: b.reference, note: b.note, finalOverrideReason: b.finalOverrideReason });
    return NextResponse.json({ success: true, data }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}

export const POST = venueScoped(handlePOST, 'edit_financials');
