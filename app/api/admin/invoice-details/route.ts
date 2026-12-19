import { NextRequest, NextResponse } from 'next/server';
import { requireRole } from '@/lib/auth/session';
import { ADMIN_ROLES } from '@/lib/auth/roles';
import { canSeeCompanyFinancials } from '@/lib/auth/financialAccess';
import { handleApiError } from '@/lib/errors';
import { platformScoped } from '@/lib/ownership/entry';
import { readJsonBody } from '@/lib/readJsonBody';
import { invoiceDetailsService } from '@/services/invoiceDetails.service';

// GET / PUT /api/admin/invoice-details — Shaadi Shopping's GST number, address and email on its invoices (19 Dec 2026). Founder only.
const noStore = { 'Cache-Control': 'no-store' };

async function founder() {
  const session = await requireRole(ADMIN_ROLES);
  if (!session) return { error: NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 }) };
  if (!canSeeCompanyFinancials(session.user.roles)) return { error: NextResponse.json({ success: false, error: 'Only the founder can change the invoice details' }, { status: 403 }) };
  return { session };
}

async function handleGET() {
  const f = await founder();
  if (f.error) return f.error;
  try {
    return NextResponse.json({ success: true, data: await invoiceDetailsService.get() }, { headers: noStore });
  } catch (err) {
    return handleApiError(err);
  }
}

async function handlePUT(req: NextRequest) {
  const f = await founder();
  if (f.error) return f.error;
  try {
    const body = ((await readJsonBody(req)) ?? {}) as Record<string, unknown>;
    const r = await invoiceDetailsService.save(body);
    if (!r.ok) return NextResponse.json({ success: false, error: 'Please check the highlighted details', fieldErrors: r.errors }, { status: 400, headers: noStore });
    return NextResponse.json({ success: true, data: r.value }, { headers: noStore });
  } catch (err) {
    return handleApiError(err);
  }
}

// Record ownership: this route works as Shaadi Shopping (lib/ownership/entry.ts).
export const GET = platformScoped(handleGET);
export const PUT = platformScoped(handlePUT);
