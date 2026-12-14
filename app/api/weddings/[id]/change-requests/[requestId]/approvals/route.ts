import { NextRequest, NextResponse } from 'next/server';
import { moneyGuard } from '@/lib/auth/moneyGuard';
import { changeRequestService } from '@/services/changeRequest.service';
import { handleApiError } from '@/lib/errors';
import { platformScoped } from '@/lib/ownership/entry';
import { readJsonBody } from '@/lib/readJsonBody';
import { canSeeCompanyFinancials } from '@/lib/auth/financialAccess';
import { staffRole } from '@/lib/changeRequest/rules';

// POST { party: SHAADI_SHOPPING | VENUE | CLIENT, decision: APPROVED | REJECTED, channel?, givenBy?, note? } — one decision per party
// the change needs, never changed. Shaadi Shopping's is the signed-in staff member's own; the venue's and the client's are recorded with
// how and who. When the last one is in, the additional invoice is made in the same step. Full money access.
async function handlePOST(req: NextRequest, { params }: { params: Promise<{ id: string; requestId: string }> }) {
  const { id, requestId } = await params;
  const guard = await moneyGuard({ wedding: id }, 'full');
  if (guard instanceof NextResponse) return guard;
  try {
    const b = await readJsonBody(req);
    const user = guard.session.user;
    const by = { role: staffRole(user.roles, canSeeCompanyFinancials(user.roles)), name: user.name ?? null };
    const data = await changeRequestService.record(id, requestId, { party: b.party, decision: b.decision, channel: b.channel, givenBy: b.givenBy, note: b.note }, user.id ?? null, by);
    return NextResponse.json({ success: true, data }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}

// Record ownership: this route works as Shaadi Shopping (lib/ownership/entry.ts).
export const POST = platformScoped(handlePOST);
