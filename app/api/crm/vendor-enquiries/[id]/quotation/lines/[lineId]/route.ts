import { NextRequest, NextResponse } from 'next/server';
import { requireRole } from '@/lib/auth/session';
import { ADMIN_ROLES } from '@/lib/auth/roles';
import { handleApiError } from '@/lib/errors';
import { readJsonBody } from '@/lib/readJsonBody';
import { platformScoped } from '@/lib/ownership/entry';
import { vendorQuotationService } from '@/services/vendorQuotation.service';
import { vendorQuoteMoneyDenied } from '@/lib/vendorQuote/access';

// POST { approve: true } | { counter: <rate> } — staff on a rate the vendor gave for one line.
async function handlePOST(req: NextRequest, { params }: { params: Promise<{ id: string; lineId: string }> }) {
  const session = await requireRole(ADMIN_ROLES);
  if (!session) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  try {
    const denied = await vendorQuoteMoneyDenied((await params).id);
    if (denied) return denied;
    const { id, lineId } = await params;
    const body = ((await readJsonBody(req)) ?? {}) as { approve?: unknown; counter?: unknown };
    return NextResponse.json({ success: true, data: await vendorQuotationService.decide(id, lineId, body, session.user.id ?? null) });
  } catch (err) {
    return handleApiError(err);
  }
}

// Record ownership: this route works as Shaadi Shopping (lib/ownership/entry.ts).
export const POST = platformScoped(handlePOST);
