import { NextRequest, NextResponse } from 'next/server';
import { handleApiError } from '@/lib/errors';
import { venueExpenseService } from '@/services/venueExpense.service';
import { venueScoped } from '@/lib/ownership/venueEntry';

// GET  /api/vendor-os/suppliers — the business's own suppliers with what has been spent with each.
// POST /api/vendor-os/suppliers — add one: { name, phone?, supplies?, gstin?, notes? }.
// Venue-scoped. A money matter: seeing needs view_financials; adding needs edit_financials.
async function handleGET() {
  try {
    return NextResponse.json({ success: true, data: await venueExpenseService.suppliers() }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return handleApiError(err);
  }
}

async function handlePOST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) ?? {};
    const result = await venueExpenseService.addSupplier(body);
    if ('errors' in result) return NextResponse.json({ success: false, error: 'Please check the highlighted fields', fieldErrors: result.errors }, { status: 400 });
    return NextResponse.json({ success: true, data: result }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}

export const GET = venueScoped(handleGET, 'view_financials');
export const POST = venueScoped(handlePOST, 'edit_financials');
