import { NextRequest, NextResponse } from 'next/server';
import { invoiceService } from '@/services/invoice.service';
import { denyUnlessCompanyFinancials } from '@/lib/auth/companyFinancialsGuard';
import { platformScoped } from '@/lib/ownership/entry';
import { READ_ONLY, toLegacyShape } from '@/lib/invoice/legacyRoute';

// One invoice of the read-only Invoices list (PR #288). No edit, no delete, no typed payment.
async function handleGET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const denied = await denyUnlessCompanyFinancials();
  if (denied) return denied;
  try {
    const { id } = await params;
    const invoice = await invoiceService.getById(id);
    if (!invoice) return NextResponse.json({ success: false, error: 'Not found' }, { status: 404 });
    return NextResponse.json({ success: true, data: toLegacyShape(invoice) });
  } catch (err) {
    console.error('GET /api/invoices/[id] failed:', err);
    return NextResponse.json({ success: false, error: 'Failed to fetch invoice' }, { status: 500 });
  }
}

// Record ownership: this route works as Shaadi Shopping (lib/ownership/entry.ts).
export const GET = platformScoped(handleGET);
export const PUT = platformScoped(READ_ONLY);
export const DELETE = platformScoped(READ_ONLY);
