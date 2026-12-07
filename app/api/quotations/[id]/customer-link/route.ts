import { NextRequest, NextResponse } from 'next/server';
import { moneyDenied } from '@/lib/auth/moneyGuard';
import { requireRole } from '@/lib/auth/session';
import { ADMIN_ROLES } from '@/lib/auth/roles';
import { handleApiError } from '@/lib/errors';
import { quotationUrl } from '@/lib/quotation/proposal';
import { quotationService } from '@/services/quotation.service';
import { platformScoped } from '@/lib/ownership/entry';

const unauthorized = () => NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
const NO_STORE = { 'Cache-Control': 'no-store' };

// POST /api/quotations/[id]/customer-link — create a NEW proposal link for a sent, still-valid quotation. Every link shared
// before keeps working. The URL is returned ONLY in this response; it is never stored and cannot be fetched again.
async function handlePOST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const denied = await moneyDenied({ quotation: (await params).id }, 'full');
  if (denied) return denied;
  const session = await requireRole(ADMIN_ROLES);
  if (!session) return unauthorized();
  try {
    const { token } = await quotationService.issueCustomerLink((await params).id, session.user.id ?? null);
    // The host staff are on (production, preview or local), so the link always points at the same site.
    return NextResponse.json({ success: true, data: { url: quotationUrl(req.nextUrl.origin, token) } }, { headers: NO_STORE });
  } catch (err) {
    return handleApiError(err);
  }
}

// DELETE /api/quotations/[id]/customer-link — always refused (409): a shared link never stops working (6 Dec 2026).
async function handleDELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const denied = await moneyDenied({ quotation: (await params).id }, 'full');
  if (denied) return denied;
  const session = await requireRole(ADMIN_ROLES);
  if (!session) return unauthorized();
  try {
    await quotationService.revokeCustomerLink((await params).id);
  } catch (err) {
    return handleApiError(err);
  }
  return NextResponse.json({ success: false, error: 'A shared link cannot be turned off' }, { status: 409, headers: NO_STORE });
}

// Record ownership: this route works as Shaadi Shopping (lib/ownership/entry.ts).
export const POST = platformScoped(handlePOST);
export const DELETE = platformScoped(handleDELETE);
