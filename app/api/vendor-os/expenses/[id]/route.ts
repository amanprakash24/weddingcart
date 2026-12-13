import { NextRequest, NextResponse } from 'next/server';
import { handleApiError } from '@/lib/errors';
import { venueExpenseService } from '@/services/venueExpense.service';
import { venueScoped } from '@/lib/ownership/venueEntry';

// PUT /api/vendor-os/expenses/[id] — change what an expense says: { date, category, method, supplierId? | paidTo?, reference?, note?,
//     weddingId? }. Never its amount: a wrong amount is reversed (…/reverse) and recorded again. A reversed expense cannot change.
// Venue-scoped: another business's expense is simply not found. Needs edit_financials.
async function handlePUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const body = (await req.json().catch(() => ({}))) ?? {};
    const result = await venueExpenseService.change((await params).id, body);
    if ('errors' in result) return NextResponse.json({ success: false, error: 'Please check the highlighted fields', fieldErrors: result.errors }, { status: 400 });
    return NextResponse.json({ success: true, data: result });
  } catch (err) {
    return handleApiError(err);
  }
}

export const PUT = venueScoped(handlePUT, 'edit_financials');
