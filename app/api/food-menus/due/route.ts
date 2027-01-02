import { NextResponse } from 'next/server';
import { handleApiError } from '@/lib/errors';
import { foodMenuService } from '@/services/foodMenu.service';
import { requireRole } from '@/lib/auth/session';
import { ADMIN_ROLES } from '@/lib/auth/roles';
import { platformScoped } from '@/lib/ownership/entry';

// GET /api/food-menus/due — the team: events whose food menu needs someone now (2 Jan 2027).
async function handleGET() {
  const session = await requireRole(ADMIN_ROLES);
  if (!session) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  try {
    return NextResponse.json({ success: true, data: await foodMenuService.due() }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return handleApiError(err);
  }
}

export const GET = platformScoped(handleGET);
