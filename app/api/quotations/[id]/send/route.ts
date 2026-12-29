import { NextRequest, NextResponse } from 'next/server';
import { moneyDenied } from '@/lib/auth/moneyGuard';
import { requireRole } from '@/lib/auth/session';
import { ADMIN_ROLES } from '@/lib/auth/roles';
import { handleApiError } from '@/lib/errors';
import { quotationService } from '@/services/quotation.service';
import { afterVendorLinkChange, sourceOfQuotation } from '@/lib/vendorEnquiry/hook';
import { platformScoped } from '@/lib/ownership/entry';

// POST /api/quotations/[id]/send — DRAFT → SENT. 400 if it has no lines or no future valid-until date,
// 409 if it is not a draft. `stageAdvanced` says whether the CRM stage moved to Quotation Sent too.
async function handlePOST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const denied = await moneyDenied({ quotation: (await params).id }, 'full');
  if (denied) return denied;
  const session = await requireRole(ADMIN_ROLES);
  if (!session) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  try {
    const { quotation, stageAdvanced } = await quotationService.send((await params).id, session.user.id ?? null);
    // Vendor quotations follow what the customer was sent — best-effort, never fails the send.
    const source = sourceOfQuotation(quotation);
    if (source) await afterVendorLinkChange(source.sourceType, source.sourceId, session.user.id ?? null);
    return NextResponse.json({ success: true, data: quotation, stageAdvanced });
  } catch (err) {
    return handleApiError(err);
  }
}

// Record ownership: this route works as Shaadi Shopping (lib/ownership/entry.ts).
export const POST = platformScoped(handlePOST);
