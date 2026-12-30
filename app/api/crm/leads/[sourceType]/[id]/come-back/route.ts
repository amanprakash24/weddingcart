import { NextRequest, NextResponse } from 'next/server';
import { moneyGuard } from '@/lib/auth/moneyGuard';
import { handleApiError } from '@/lib/errors';
import { isSourceType } from '@/lib/crm/subject';
import { platformScoped } from '@/lib/ownership/entry';
import { readJsonBody } from '@/lib/readJsonBody';
import { leadDetailsService } from '@/services/leadDetails.service';
import { afterVendorLinkChange } from '@/lib/vendorEnquiry/hook';

// POST /api/crm/leads/[sourceType]/[id]/come-back { date } — a customer who booked and then cancelled continues on a new date, with the
// same quotation, booking, invoice and payments (services/leadDetails.service.ts).
async function handlePOST(req: NextRequest, { params }: { params: Promise<{ sourceType: string; id: string }> }) {
  const { sourceType, id } = await params;
  if (!isSourceType(sourceType)) return NextResponse.json({ success: false, error: 'Invalid sourceType' }, { status: 400 });
  const guard = await moneyGuard({ source: { sourceType, id } }, 'full');
  if (guard instanceof NextResponse) return guard;
  const actorId = guard.session.user.id ?? null;
  try {
    const body = (await readJsonBody(req)) as { date?: unknown } | null;
    const data = await leadDetailsService.comeBack(sourceType, id, body?.date, actorId);
    await afterVendorLinkChange(sourceType, id, actorId); // vendors are asked about the new date (never fails the save)
    return NextResponse.json({ success: true, data });
  } catch (err) {
    return handleApiError(err);
  }
}

// Record ownership: this route works as Shaadi Shopping (lib/ownership/entry.ts).
export const POST = platformScoped(handlePOST);
