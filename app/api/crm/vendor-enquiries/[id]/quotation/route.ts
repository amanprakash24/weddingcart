import { NextRequest, NextResponse } from 'next/server';
import { requireRole } from '@/lib/auth/session';
import { ADMIN_ROLES } from '@/lib/auth/roles';
import { handleApiError } from '@/lib/errors';
import { readJsonBody } from '@/lib/readJsonBody';
import { platformScoped } from '@/lib/ownership/entry';
import { vendorQuotationService } from '@/services/vendorQuotation.service';
import { vendorQuoteMoneyDenied } from '@/lib/vendorQuote/access';

// The vendor quotation of one vendor enquiry (PR B): GET the lines; PATCH our rates, the note and the vendor advance.
type Ctx = { params: Promise<{ id: string }> };

async function handleGET(_req: NextRequest, { params }: Ctx) {
  if (!(await requireRole(ADMIN_ROLES))) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  try {
    const denied = await vendorQuoteMoneyDenied((await params).id);
    if (denied) return denied;
    return NextResponse.json({ success: true, data: await vendorQuotationService.staffView((await params).id) });
  } catch (err) {
    return handleApiError(err);
  }
}

async function handlePATCH(req: NextRequest, { params }: Ctx) {
  const session = await requireRole(ADMIN_ROLES);
  if (!session) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  try {
    const denied = await vendorQuoteMoneyDenied((await params).id);
    if (denied) return denied;
    const body = (await readJsonBody(req)) as { rates?: unknown; note?: unknown; advance?: unknown };
    return NextResponse.json({ success: true, data: await vendorQuotationService.save((await params).id, body ?? {}, session.user.id ?? null) });
  } catch (err) {
    return handleApiError(err);
  }
}

// Record ownership: this route works as Shaadi Shopping (lib/ownership/entry.ts).
export const GET = platformScoped(handleGET);
export const PATCH = platformScoped(handlePATCH);
