import { NextRequest, NextResponse } from 'next/server';
import { handleApiError } from '@/lib/errors';
import { venueVendorJobService } from '@/services/venueVendorJob.service';
import { venueScoped } from '@/lib/ownership/venueEntry';

// GET /api/vendor-os/vivah-vendors?q=… — vendors on Vivah OS, found by name, for booking one on an event (venue → vendor jobs,
// 22 Dec 2026). Name, category and city only. Needs edit_financials (only someone who can book a vendor searches for one).
async function handleGET(req: NextRequest) {
  try {
    return NextResponse.json({ success: true, data: await venueVendorJobService.searchVendors(req.nextUrl.searchParams.get('q')) }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return handleApiError(err);
  }
}

export const GET = venueScoped(handleGET, 'edit_financials');
