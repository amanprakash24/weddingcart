import { NextRequest, NextResponse } from 'next/server';
import { handleApiError } from '@/lib/errors';
import { readJsonBody } from '@/lib/readJsonBody';
import { foodMenuService } from '@/services/foodMenu.service';
import { getSession } from '@/lib/auth/session';
import { venueScoped } from '@/lib/ownership/venueEntry';

// /api/vendor-os/weddings/[id]/food/[menuId] — PATCH: { action: confirm | ask | keep | choose, version, note?, picks?, request? }. DELETE: remove it (not once sent).
type Ctx = { params: Promise<{ id: string; menuId: string }> };

async function handlePATCH(req: NextRequest, { params }: Ctx) {
  try {
    const p = await params;
    const body = ((await readJsonBody(req)) ?? {}) as Record<string, unknown>;
    return NextResponse.json({ success: true, data: await foodMenuService.teamAction(p.id, p.menuId, body, (await getSession())?.user?.id ?? null) }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return handleApiError(err);
  }
}

async function handleDELETE(_req: NextRequest, { params }: Ctx) {
  try {
    const p = await params;
    return NextResponse.json({ success: true, data: await foodMenuService.remove(p.id, p.menuId, (await getSession())?.user?.id ?? null) }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return handleApiError(err);
  }
}

export const PATCH = venueScoped(handlePATCH, 'weddings');
export const DELETE = venueScoped(handleDELETE, 'weddings');
