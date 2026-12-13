import { NextRequest, NextResponse } from 'next/server';
import { handleApiError } from '@/lib/errors';
import { venueCostSheetService } from '@/services/venueCostSheet.service';
import { venueScoped } from '@/lib/ownership/venueEntry';

// GET /api/vendor-os/weddings/[id]/cost-sheet — the booking's cost sheet: agreed and received, estimated and actual costs by
//     category, and what it earns. Needs view_financials.
// PUT /api/vendor-os/weddings/[id]/cost-sheet — { lines: [{ category, amount }] }: save the estimates (blank clears one).
//     Needs edit_financials; refused once the booking is completed or cancelled.
// Venue-scoped: another business's booking is simply not found.
type Ctx = { params: Promise<{ id: string }> };

async function handleGET(_req: NextRequest, { params }: Ctx) {
  try {
    return NextResponse.json({ success: true, data: await venueCostSheetService.get((await params).id) }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return handleApiError(err);
  }
}

async function handlePUT(req: NextRequest, { params }: Ctx) {
  try {
    const body = ((await req.json().catch(() => ({}))) ?? {}) as { lines?: unknown };
    const result = await venueCostSheetService.saveEstimates((await params).id, body.lines);
    if ('errors' in result) return NextResponse.json({ success: false, error: 'Please check the highlighted amounts', fieldErrors: result.errors }, { status: 400 });
    return NextResponse.json({ success: true, data: result.data });
  } catch (err) {
    return handleApiError(err);
  }
}

export const GET = venueScoped(handleGET, 'view_financials');
export const PUT = venueScoped(handlePUT, 'edit_financials');
