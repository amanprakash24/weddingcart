import { NextRequest, NextResponse } from 'next/server';
import { requireRole } from '@/lib/auth/session';
import { ADMIN_ROLES } from '@/lib/auth/roles';
import { handleApiError } from '@/lib/errors';
import { platformScoped } from '@/lib/ownership/entry';
import { vendorQuotationService } from '@/services/vendorQuotation.service';
import { vendorQuoteMoneyDenied } from '@/lib/vendorQuote/access';

const NO_STORE = { 'Cache-Control': 'no-store' } as const;

// POST — a new private link for the vendor (a link sent earlier keeps working). The link is in this answer only.
async function handlePOST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireRole(ADMIN_ROLES);
  if (!session) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  try {
    const denied = await vendorQuoteMoneyDenied((await params).id);
    if (denied) return denied;
    const { url, view } = await vendorQuotationService.send((await params).id, req.nextUrl.origin, session.user.id ?? null);
    return NextResponse.json({ success: true, data: view, url }, { headers: NO_STORE });
  } catch (err) {
    return handleApiError(err);
  }
}

// Record ownership: this route works as Shaadi Shopping (lib/ownership/entry.ts).
export const POST = platformScoped(handlePOST);
