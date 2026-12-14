import { NextRequest, NextResponse } from 'next/server';
import { handleApiError } from '@/lib/errors';
import { venueBillService } from '@/services/venueBill.service';
import { venueScoped } from '@/lib/ownership/venueEntry';

// GET  /api/vendor-os/bills?show=all&supplierId=&weddingId= — "Money → To pay": the business's supplier bills still owed, most
//      urgent first (show=all: every bill, settled and cancelled ones after), what is owed in all, and the pickers.
// POST /api/vendor-os/bills — record a bill: { supplierId, billNumber?, billDate, dueDate?, amount, gstAmount?, category, weddingId?,
//      note? }. Venue-scoped (lib/ownership/venueEntry.ts). Seeing needs view_financials; recording needs edit_financials.
async function handleGET(req: NextRequest) {
  try {
    const q = req.nextUrl.searchParams;
    const data = await venueBillService.toPay({ show: q.get('show'), supplierId: q.get('supplierId'), weddingId: q.get('weddingId') });
    return NextResponse.json({ success: true, data }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return handleApiError(err);
  }
}

async function handlePOST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) ?? {};
    const result = await venueBillService.add(body);
    if ('errors' in result) return NextResponse.json({ success: false, error: 'Please check the highlighted fields', fieldErrors: result.errors }, { status: 400 });
    return NextResponse.json({ success: true, data: result }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}

export const GET = venueScoped(handleGET, 'view_financials');
export const POST = venueScoped(handlePOST, 'edit_financials');
