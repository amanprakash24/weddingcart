import type { NextResponse } from 'next/server';
import { moneyDenied } from '@/lib/auth/moneyGuard';
import { vendorQuotationService } from '@/services/vendorQuotation.service';

// A vendor quotation that belongs to a wedding (PR B part 2): its rates are that wedding's vendor money, so the staff routes refuse
// anyone without full money access to the wedding (the coordinator and the founder) — the same rule as the wedding's own vendor screens.
// A lead-stage quotation keeps the CRM rule (staff). An unknown id falls through to the route's own "not found".
export async function vendorQuoteMoneyDenied(enquiryId: string): Promise<NextResponse | null> {
  const weddingId = await vendorQuotationService.weddingIdOf(enquiryId).catch(() => null);
  return weddingId ? moneyDenied({ wedding: weddingId }, 'full') : null;
}
