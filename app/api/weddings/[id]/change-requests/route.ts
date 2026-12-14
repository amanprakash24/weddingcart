import { NextRequest, NextResponse } from 'next/server';
import { moneyGuard } from '@/lib/auth/moneyGuard';
import { changeRequestService } from '@/services/changeRequest.service';
import { handleApiError } from '@/lib/errors';
import { platformScoped } from '@/lib/ownership/entry';
import { readJsonBody } from '@/lib/readJsonBody';

// Extras and changes after booking (PR #288, 6 Dec 2026). GET: every request of the wedding with its approvals (money read access).
// POST { type, title, description?, agreementLine?, weddingEventId? }: staff ask for one (full money access). Pricing, the parties'
// decisions and the additional invoice: ./[requestId] and ./[requestId]/approvals.
async function handleGET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const guard = await moneyGuard({ wedding: id }, 'read');
  if (guard instanceof NextResponse) return guard;
  try {
    return NextResponse.json({ success: true, data: await changeRequestService.listForWedding(id) }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return handleApiError(err);
  }
}

async function handlePOST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const guard = await moneyGuard({ wedding: id }, 'full');
  if (guard instanceof NextResponse) return guard;
  try {
    const body = await readJsonBody(req);
    return NextResponse.json({ success: true, data: await changeRequestService.create(id, body, guard.session.user.id ?? null, { byClient: false }) }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}

// Record ownership: this route works as Shaadi Shopping (lib/ownership/entry.ts).
export const GET = platformScoped(handleGET);
export const POST = platformScoped(handlePOST);
