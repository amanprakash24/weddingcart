import { NextRequest, NextResponse } from 'next/server';
import { handleApiError } from '@/lib/errors';
import { venueBillService } from '@/services/venueBill.service';
import { venueScoped } from '@/lib/ownership/venueEntry';

// GET /api/vendor-os/bills/[id] — one bill with its payments.
// PUT /api/vendor-os/bills/[id] — change its details (same fields as recording). Its total cannot go below what is paid, and its
//     supplier stays once anything is paid. A cancelled bill cannot change.
// Venue-scoped: another business's bill is simply not found. Seeing needs view_financials; changing needs edit_financials.
type Ctx = { params: Promise<{ id: string }> };

async function handleGET(_req: NextRequest, { params }: Ctx) {
  try {
    return NextResponse.json({ success: true, data: await venueBillService.get((await params).id) }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return handleApiError(err);
  }
}

async function handlePUT(req: NextRequest, { params }: Ctx) {
  try {
    const body = (await req.json().catch(() => ({}))) ?? {};
    const result = await venueBillService.change((await params).id, body);
    if ('errors' in result) return NextResponse.json({ success: false, error: 'Please check the highlighted fields', fieldErrors: result.errors }, { status: 400 });
    return NextResponse.json({ success: true, data: result });
  } catch (err) {
    return handleApiError(err);
  }
}

export const GET = venueScoped(handleGET, 'view_financials');
export const PUT = venueScoped(handlePUT, 'edit_financials');
