import { NextRequest, NextResponse } from 'next/server';
import { handleApiError } from '@/lib/errors';
import { venueCostSheetService } from '@/services/venueCostSheet.service';
import { venueScoped } from '@/lib/ownership/venueEntry';

// GET /api/vendor-os/money-month?month=YYYY-MM — the business's month in cash: received from its own customers against expenses
// and supplier-bill payments. Venue-scoped; needs view_financials.
async function handleGET(req: NextRequest) {
  try {
    return NextResponse.json({ success: true, data: await venueCostSheetService.month(req.nextUrl.searchParams.get('month')) }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return handleApiError(err);
  }
}

export const GET = venueScoped(handleGET, 'view_financials');
