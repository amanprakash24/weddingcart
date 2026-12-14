import { NextRequest, NextResponse } from 'next/server';
import { handleApiError } from '@/lib/errors';
import { venueExpenseService } from '@/services/venueExpense.service';
import { venueScoped } from '@/lib/ownership/venueEntry';

// POST /api/vendor-os/expenses/[id]/reverse — { reason }: a wrong entry is reversed, never deleted. It stays listed, struck
// through, with who reversed it and why, and no total counts it. Venue-scoped. Needs edit_financials.
async function handlePOST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const body = (await req.json().catch(() => ({}))) ?? {};
    const result = await venueExpenseService.reverse((await params).id, body.reason);
    if ('errors' in result) return NextResponse.json({ success: false, error: result.errors.reason, fieldErrors: result.errors }, { status: 400 });
    return NextResponse.json({ success: true, data: result });
  } catch (err) {
    return handleApiError(err);
  }
}

export const POST = venueScoped(handlePOST, 'edit_financials');
