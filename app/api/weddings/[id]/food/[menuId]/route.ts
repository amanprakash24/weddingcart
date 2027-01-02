import { NextRequest, NextResponse } from 'next/server';
import { handleApiError } from '@/lib/errors';
import { readJsonBody } from '@/lib/readJsonBody';
import { foodMenuService } from '@/services/foodMenu.service';
import { requireRole } from '@/lib/auth/session';
import { ADMIN_ROLES } from '@/lib/auth/roles';
import { platformScoped } from '@/lib/ownership/entry';

// /api/weddings/[id]/food/[menuId] — PATCH: { action: confirm | ask | keep | choose, version, note?, picks?, request? }. DELETE: remove it (not once sent).
type Ctx = { params: Promise<{ id: string; menuId: string }> };

async function handlePATCH(req: NextRequest, { params }: Ctx) {
  const session = await requireRole(ADMIN_ROLES);
  if (!session) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  try {
    const p = await params;
    const body = ((await readJsonBody(req)) ?? {}) as Record<string, unknown>;
    return NextResponse.json({ success: true, data: await foodMenuService.teamAction(p.id, p.menuId, body, session.user?.id ?? null) }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return handleApiError(err);
  }
}

async function handleDELETE(_req: NextRequest, { params }: Ctx) {
  const session = await requireRole(ADMIN_ROLES);
  if (!session) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  try {
    const p = await params;
    return NextResponse.json({ success: true, data: await foodMenuService.remove(p.id, p.menuId, session.user?.id ?? null) }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return handleApiError(err);
  }
}

export const PATCH = platformScoped(handlePATCH);
export const DELETE = platformScoped(handleDELETE);
