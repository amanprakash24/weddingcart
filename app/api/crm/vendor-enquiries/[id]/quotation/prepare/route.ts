import { NextRequest, NextResponse } from 'next/server';
import { requireRole } from '@/lib/auth/session';
import { ADMIN_ROLES } from '@/lib/auth/roles';
import { handleApiError } from '@/lib/errors';
import { platformScoped } from '@/lib/ownership/entry';
import { vendorQuotationService } from '@/services/vendorQuotation.service';
import { vendorQuoteMoneyDenied } from '@/lib/vendorQuote/access';

// POST — (re)build the vendor quotation's lines from the couple's current quotation (this vendor's lines only).
async function handlePOST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireRole(ADMIN_ROLES);
  if (!session) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  try {
    const denied = await vendorQuoteMoneyDenied((await params).id);
    if (denied) return denied;
    return NextResponse.json({ success: true, data: await vendorQuotationService.prepare((await params).id, session.user.id ?? null) });
  } catch (err) {
    return handleApiError(err);
  }
}

// Record ownership: this route works as Shaadi Shopping (lib/ownership/entry.ts).
export const POST = platformScoped(handlePOST);
