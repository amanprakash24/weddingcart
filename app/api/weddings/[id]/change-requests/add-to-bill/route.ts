import { NextRequest, NextResponse } from 'next/server';
import { moneyGuard } from '@/lib/auth/moneyGuard';
import { canSeeCompanyFinancials } from '@/lib/auth/financialAccess';
import { staffRole } from '@/lib/changeRequest/rules';
import { handleApiError } from '@/lib/errors';
import { platformScoped } from '@/lib/ownership/entry';
import { readJsonBody } from '@/lib/readJsonBody';
import { changeRequestService } from '@/services/changeRequest.service';

// POST /api/weddings/[id]/change-requests/add-to-bill — "Add to the bill" in one step (19 Dec 2026): { lines: [{ description, quantity,
// rate, gstPercent }], title?, weddingEventId?, affectsVenue, venue?: { channel, givenBy }, clientAgreed, client?: { channel, givenBy } }.
// With the customer's agreement recorded, the additional invoice is made at once. Full money access.
async function handlePOST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const guard = await moneyGuard({ wedding: id }, 'full');
  if (guard instanceof NextResponse) return guard;
  try {
    const body = ((await readJsonBody(req)) ?? {}) as Record<string, unknown>;
    const user = guard.session.user;
    const by = { role: staffRole(user.roles, canSeeCompanyFinancials(user.roles)), name: user.name ?? null };
    return NextResponse.json({ success: true, data: await changeRequestService.addToBill(id, body, user.id ?? null, by) }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}

// Record ownership: this route works as Shaadi Shopping (lib/ownership/entry.ts).
export const POST = platformScoped(handlePOST);
