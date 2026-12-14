import { NextResponse } from 'next/server';
import { handleApiError } from '@/lib/errors';
import { venueBillService } from '@/services/venueBill.service';
import { venueScoped } from '@/lib/ownership/venueEntry';

// GET /api/vendor-os/bills/summary — for Today's cards: what the business owes its suppliers in all, overdue, and due in the
// next 7 days. Venue-scoped; only for a member who may see money.
async function handleGET() {
  try {
    return NextResponse.json({ success: true, data: await venueBillService.summary() }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return handleApiError(err);
  }
}

export const GET = venueScoped(handleGET, 'view_financials');
