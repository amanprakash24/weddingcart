import { NextRequest, NextResponse } from 'next/server';
import { handleApiError } from '@/lib/errors';
import { readJsonBody } from '@/lib/readJsonBody';
import { foodMenuService } from '@/services/foodMenu.service';
import { requireRole } from '@/lib/auth/session';
import { ADMIN_ROLES } from '@/lib/auth/roles';
import { platformScoped } from '@/lib/ownership/entry';

// /api/weddings/[id]/food — the food menus of an event, for the team (2 Jan 2027). GET: the menus, the functions and the saved cards.
// POST: add or change one: { id?, version?, functionId, name, sections: [{ title, choose, dishes }], included, lastDate, openedEarly, saveCard }.
type Ctx = { params: Promise<{ id: string }> };

async function handleGET(_req: NextRequest, { params }: Ctx) {
  const session = await requireRole(ADMIN_ROLES);
  if (!session) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  try {
    const p = await params;
    return NextResponse.json({ success: true, data: await foodMenuService.forTeam(p.id) }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return handleApiError(err);
  }
}

async function handlePOST(req: NextRequest, { params }: Ctx) {
  const session = await requireRole(ADMIN_ROLES);
  if (!session) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  try {
    const p = await params;
    const body = ((await readJsonBody(req)) ?? {}) as Record<string, unknown>;
    return NextResponse.json({ success: true, data: await foodMenuService.save(p.id, body, session.user?.id ?? null) }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return handleApiError(err);
  }
}

export const GET = platformScoped(handleGET);
export const POST = platformScoped(handlePOST);
