import { NextRequest, NextResponse } from 'next/server';
import { handleApiError } from '@/lib/errors';
import { venueExpenseService } from '@/services/venueExpense.service';
import { venueScoped } from '@/lib/ownership/venueEntry';

// GET  /api/vendor-os/expenses?month=YYYY-MM&category=&supplierId=&weddingId= — "Money → Spent": one month of the business's own
//      spending with its totals, and the suppliers and bookings to pick from.
// POST /api/vendor-os/expenses — record one: { date, amount, category, method, supplierId? | paidTo?, reference?, note?, weddingId? }.
// Venue-scoped (lib/ownership/venueEntry.ts): always the logged-in business's own. Seeing needs view_financials; recording needs
// edit_financials.
async function handleGET(req: NextRequest) {
  try {
    const q = req.nextUrl.searchParams;
    const data = await venueExpenseService.spent({ month: q.get('month'), category: q.get('category'), supplierId: q.get('supplierId'), weddingId: q.get('weddingId') });
    return NextResponse.json({ success: true, data }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return handleApiError(err);
  }
}

async function handlePOST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) ?? {};
    const result = await venueExpenseService.record(body);
    if ('errors' in result) return NextResponse.json({ success: false, error: 'Please check the highlighted fields', fieldErrors: result.errors }, { status: 400 });
    return NextResponse.json({ success: true, data: result }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}

export const GET = venueScoped(handleGET, 'view_financials');
export const POST = venueScoped(handlePOST, 'edit_financials');
