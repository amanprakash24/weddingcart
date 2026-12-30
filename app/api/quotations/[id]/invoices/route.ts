import { NextRequest, NextResponse } from 'next/server';
import { moneyGuard } from '@/lib/auth/moneyGuard';
import { handleApiError } from '@/lib/errors';
import { invoicesOfQuotation } from '@/services/leadInvoices.service';
import { platformScoped } from '@/lib/ownership/entry';

// GET /api/quotations/[id]/invoices — the quotation's invoices, ready to print, for the lead page. Read-only.
async function handleGET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const guard = await moneyGuard({ quotation: id }, 'read');
  if (guard instanceof NextResponse) return guard;
  try {
    return NextResponse.json({ success: true, data: await invoicesOfQuotation(id) });
  } catch (err) {
    return handleApiError(err);
  }
}

// Record ownership: this route works as Shaadi Shopping (lib/ownership/entry.ts).
export const GET = platformScoped(handleGET);
