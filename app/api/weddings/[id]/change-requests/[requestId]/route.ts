import { NextRequest, NextResponse } from 'next/server';
import { moneyGuard } from '@/lib/auth/moneyGuard';
import { changeRequestService } from '@/services/changeRequest.service';
import { handleApiError } from '@/lib/errors';
import { platformScoped } from '@/lib/ownership/entry';
import { readJsonBody } from '@/lib/readJsonBody';

// PATCH { action: 'price', lines: [{ description, quantity, rate, gstPercent }], affectsVenue: boolean, type?, agreementLine? } — price
// it and send it to the parties (its terms are frozen from here); or { action: 'withdraw', reason }. Full money access.
async function handlePATCH(req: NextRequest, { params }: { params: Promise<{ id: string; requestId: string }> }) {
  const { id, requestId } = await params;
  const guard = await moneyGuard({ wedding: id }, 'full');
  if (guard instanceof NextResponse) return guard;
  const actor = guard.session.user.id ?? null;
  try {
    const body = await readJsonBody(req);
    if (body.action === 'price') {
      return NextResponse.json({ success: true, data: await changeRequestService.price(id, requestId, { lines: body.lines, affectsVenue: body.affectsVenue, type: body.type, agreementLine: body.agreementLine }, actor) });
    }
    if (body.action === 'withdraw') {
      return NextResponse.json({ success: true, data: await changeRequestService.withdraw(id, requestId, body.reason, actor) });
    }
    return NextResponse.json({ success: false, error: 'Unknown action' }, { status: 400 });
  } catch (err) {
    return handleApiError(err);
  }
}

// Record ownership: this route works as Shaadi Shopping (lib/ownership/entry.ts).
export const PATCH = platformScoped(handlePATCH);
