import { NextRequest, NextResponse } from 'next/server';
import { handleApiError } from '@/lib/errors';
import { readJsonBody } from '@/lib/readJsonBody';
import { foodMenuService } from '@/services/foodMenu.service';
import { requireRole } from '@/lib/auth/session';
import { Role } from '@/lib/auth/roles';
import { platformScoped } from '@/lib/ownership/entry';
import { asCoupleWedding } from '@/lib/customer/coupleEntry';

// PATCH /api/customer/weddings/[id]/food/[menuId] — { action: save | send | take-back | ask-change, version, picks?, request?, note? }.
// The couple only ('menu'): the whole family may look, one login decides.
async function handlePATCH(req: NextRequest, { params }: { params: Promise<{ id: string; menuId: string }> }) {
  const session = await requireRole([Role.CUSTOMER]);
  if (!session?.user?.id) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  try {
    const { id, menuId } = await params;
    const userId = session.user.id;
    const body = ((await readJsonBody(req)) ?? {}) as Record<string, unknown>;
    return NextResponse.json({ success: true, data: await asCoupleWedding(id, userId, () => foodMenuService.clientAction(id, menuId, body, userId), 'menu') }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return handleApiError(err);
  }
}

export const PATCH = platformScoped(handlePATCH);
