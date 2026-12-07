import { NextRequest, NextResponse } from 'next/server';
import { moneyGuard, type MoneyTarget } from '@/lib/auth/moneyGuard';
import { canSeeCompanyFinancials } from '@/lib/auth/financialAccess';
import { handleApiError } from '@/lib/errors';
import { readJsonBody } from '@/lib/readJsonBody';
import type { ReversalScope } from '@/services/paymentCorrection.service';

// The handlers behind the payment correction routes (a wedding's Money tab, and a lead's quotation before the wedding exists).
// Founder only: correcting money already on the books is not part of a coordinator's full money access.
async function founderGuard(target: MoneyTarget, what: string) {
  const guard = await moneyGuard(target, 'full');
  if (guard instanceof NextResponse) return guard;
  if (!canSeeCompanyFinancials(guard.session.user.roles ?? [])) {
    return NextResponse.json({ success: false, error: `Only the founder can ${what}.` }, { status: 403 });
  }
  return guard;
}

export async function handleReverse(req: NextRequest, target: MoneyTarget, scope: ReversalScope, paymentId: string) {
  const guard = await founderGuard(target, 'reverse a payment');
  if (guard instanceof NextResponse) return guard;
  const { session } = guard;
  try {
    const body = (await readJsonBody(req)) as { reason?: unknown } | null;
    const { paymentCorrectionService } = await import('@/services/paymentCorrection.service');
    const result = await paymentCorrectionService.reversePayment(scope, paymentId, { reason: body?.reason }, session.user.id ?? null);
    return NextResponse.json({ success: true, data: result });
  } catch (err) {
    return handleApiError(err);
  }
}

// PATCH { reference?, paidAt?, reason? } — the UTR / reference and the date it was paid.
export async function handleEdit(req: NextRequest, target: MoneyTarget, scope: ReversalScope, paymentId: string) {
  const guard = await founderGuard(target, 'edit a payment');
  if (guard instanceof NextResponse) return guard;
  const { session } = guard;
  try {
    const body = ((await readJsonBody(req)) ?? {}) as { reference?: unknown; paidAt?: unknown; reason?: unknown };
    const { paymentCorrectionService } = await import('@/services/paymentCorrection.service');
    const result = await paymentCorrectionService.editPayment(scope, paymentId, { reference: body.reference, paidAt: body.paidAt, reason: body.reason }, session.user.id ?? null);
    return NextResponse.json({ success: true, data: result });
  } catch (err) {
    return handleApiError(err);
  }
}
