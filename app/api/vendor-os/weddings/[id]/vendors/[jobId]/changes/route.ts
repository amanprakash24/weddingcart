import { NextRequest, NextResponse } from 'next/server';
import { handleApiError } from '@/lib/errors';
import { venueVendorJobService } from '@/services/venueVendorJob.service';
import { venueScoped } from '@/lib/ownership/venueEntry';

// POST /api/vendor-os/weddings/[id]/vendors/[jobId]/changes — { kind: 'DECREASE' (Deduction) | 'EXTRA_WORK' (Extra), amount, reason }:
// a written change after booking, with a compulsory note the vendor sees. Never an edit to the agreed amount; never below what was
// already paid. Needs edit_financials.
type Ctx = { params: Promise<{ id: string; jobId: string }> };

async function handlePOST(req: NextRequest, { params }: Ctx) {
  try {
    const { id, jobId } = await params;
    const b = ((await req.json().catch(() => ({}))) ?? {}) as Record<string, unknown>;
    const data = await venueVendorJobService.adjust(id, jobId, { kind: b.kind, amount: b.amount, reason: b.reason });
    return NextResponse.json({ success: true, data }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}

export const POST = venueScoped(handlePOST, 'edit_financials');
