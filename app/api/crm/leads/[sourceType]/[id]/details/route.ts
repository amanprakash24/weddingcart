import { NextRequest, NextResponse } from 'next/server';
import { moneyGuard } from '@/lib/auth/moneyGuard';
import { handleApiError } from '@/lib/errors';
import { isSourceType } from '@/lib/crm/subject';
import { platformScoped } from '@/lib/ownership/entry';
import { readJsonBody } from '@/lib/readJsonBody';
import { leadDetailsService } from '@/services/leadDetails.service';
import { afterVendorLinkChange } from '@/lib/vendorEnquiry/hook';
import type { EditDetailsInput } from '@/lib/crm/editDetails';

// PATCH /api/crm/leads/[sourceType]/[id]/details — change the contact name, the name on the quotation, the event date and the guests of
// a lead still being discussed (services/leadDetails.service.ts). It can change the quotation, so it needs the same access as the quotation.
async function handlePATCH(req: NextRequest, { params }: { params: Promise<{ sourceType: string; id: string }> }) {
  const { sourceType, id } = await params;
  if (!isSourceType(sourceType)) return NextResponse.json({ success: false, error: 'Invalid sourceType' }, { status: 400 });
  const guard = await moneyGuard({ source: { sourceType, id } }, 'full');
  if (guard instanceof NextResponse) return guard;
  const actorId = guard.session.user.id ?? null;
  try {
    const body = (await readJsonBody(req)) as EditDetailsInput | null;
    const data = await leadDetailsService.edit(sourceType, id, body ?? {}, actorId);
    // Vendors are asked about the new date, and their quotations follow (best-effort, never fails the save).
    await afterVendorLinkChange(sourceType, id, actorId);
    return NextResponse.json({ success: true, data });
  } catch (err) {
    return handleApiError(err);
  }
}

// Record ownership: this route works as Shaadi Shopping (lib/ownership/entry.ts).
export const PATCH = platformScoped(handlePATCH);
