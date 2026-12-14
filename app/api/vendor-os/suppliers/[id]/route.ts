import { NextRequest, NextResponse } from 'next/server';
import { handleApiError } from '@/lib/errors';
import { venueExpenseService } from '@/services/venueExpense.service';
import { venueBillService } from '@/services/venueBill.service';
import { venueScoped } from '@/lib/ownership/venueEntry';

// GET    /api/vendor-os/suppliers/[id] — one supplier with everything paid to them and their bills.
// PUT    /api/vendor-os/suppliers/[id] — change its details: { name, phone?, supplies?, gstin?, notes? }.
// PATCH  /api/vendor-os/suppliers/[id] — { archived }: archive it (not offered for new entries, history kept) or bring it back.
// DELETE /api/vendor-os/suppliers/[id] — only one with nothing on record; one with history is archived instead.
// Venue-scoped: another business's supplier is simply not found. Seeing needs view_financials; changes need edit_financials.
type Ctx = { params: Promise<{ id: string }> };

async function handleGET(_req: NextRequest, { params }: Ctx) {
  try {
    const id = (await params).id;
    const one = await venueExpenseService.supplier(id);
    const { bills } = await venueBillService.forSupplier(id);
    return NextResponse.json({ success: true, data: { ...one, bills } }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return handleApiError(err);
  }
}

async function handlePUT(req: NextRequest, { params }: Ctx) {
  try {
    const body = (await req.json().catch(() => ({}))) ?? {};
    const result = await venueExpenseService.changeSupplier((await params).id, body);
    if ('errors' in result) return NextResponse.json({ success: false, error: 'Please check the highlighted fields', fieldErrors: result.errors }, { status: 400 });
    return NextResponse.json({ success: true, data: result });
  } catch (err) {
    return handleApiError(err);
  }
}

async function handlePATCH(req: NextRequest, { params }: Ctx) {
  try {
    const body = (await req.json().catch(() => ({}))) ?? {};
    if (typeof body.archived !== 'boolean') return NextResponse.json({ success: false, error: 'Say whether to archive it or bring it back' }, { status: 400 });
    return NextResponse.json({ success: true, data: await venueExpenseService.setArchived((await params).id, body.archived) });
  } catch (err) {
    return handleApiError(err);
  }
}

async function handleDELETE(_req: NextRequest, { params }: Ctx) {
  try {
    await venueExpenseService.removeSupplier((await params).id);
    return NextResponse.json({ success: true });
  } catch (err) {
    return handleApiError(err);
  }
}

export const GET = venueScoped(handleGET, 'view_financials');
export const PUT = venueScoped(handlePUT, 'edit_financials');
export const PATCH = venueScoped(handlePATCH, 'edit_financials');
export const DELETE = venueScoped(handleDELETE, 'edit_financials');
