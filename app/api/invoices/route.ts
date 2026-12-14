import { NextResponse } from 'next/server';
import { invoiceService } from '@/services/invoice.service';
import { denyUnlessCompanyFinancials } from '@/lib/auth/companyFinancialsGuard';
import { READ_ONLY, toLegacyShape } from '@/lib/invoice/legacyRoute';
import { platformScoped } from '@/lib/ownership/entry';

// The old global Invoices screen — READ ONLY since PR #288 (6 Dec 2026): GET lists the invoices that are not on a wedding, each with
// where it came from (`source`). Creating, editing, deleting and typing a paid amount are gone: a wedding's invoices come from its
// agreement or an approved change request, in the wedding's Money section.
//
// Company financials only (lib/auth/financialAccess.ts): it lists every such invoice with its amounts.
async function handleGET() {
  const denied = await denyUnlessCompanyFinancials();
  if (denied) return denied;
  try {
    const { data } = await invoiceService.list();
    return NextResponse.json({ success: true, data: data.map(toLegacyShape) });
  } catch (err) {
    console.error('GET /api/invoices failed:', err);
    return NextResponse.json({ success: false, error: 'Failed to fetch invoices' }, { status: 500 });
  }
}

// Record ownership: this route works as Shaadi Shopping (lib/ownership/entry.ts).
export const GET = platformScoped(handleGET);
export const POST = platformScoped(READ_ONLY);
