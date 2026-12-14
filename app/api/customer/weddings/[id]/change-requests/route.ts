import { NextRequest, NextResponse } from 'next/server';
import { requireRole } from '@/lib/auth/session';
import { Role } from '@/lib/auth/roles';
import { handleApiError } from '@/lib/errors';
import { platformScoped } from '@/lib/ownership/entry';
import { asCoupleWedding } from '@/lib/customer/coupleEntry';
import { changeRequestService } from '@/services/changeRequest.service';
import { readJsonBody } from '@/lib/readJsonBody';

// The couple ask for an extra or a change after booking (PR #288). No price from them: the team prices it, the parties confirm, and the
// couple approve the amount in My Wedding before anything is billed. GET: their requests. Couple / full-access family only.
async function handleGET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireRole([Role.CUSTOMER]);
  if (!session?.user?.id) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  try {
    const { id } = await params;
    return NextResponse.json({ success: true, data: await asCoupleWedding(id, session.user.id, () => changeRequestService.listForCouple(id), 'money') });
  } catch (error) {
    return handleApiError(error);
  }
}

async function handlePOST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireRole([Role.CUSTOMER]);
  if (!session?.user?.id) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  try {
    const { id } = await params;
    const b = await readJsonBody(req);
    const userId = session.user.id;
    const data = await asCoupleWedding(id, userId, () => changeRequestService.create(id, { title: b.title, description: b.description, weddingEventId: b.weddingEventId }, userId, { byClient: true }), 'money');
    return NextResponse.json({ success: true, data: { id: data.id, number: data.number, title: data.title, status: data.status } }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}

// Record ownership: entered as Shaadi Shopping, then run in the business of the couple's own wedding (lib/customer/coupleEntry.ts).
export const GET = platformScoped(handleGET);
export const POST = platformScoped(handlePOST);
