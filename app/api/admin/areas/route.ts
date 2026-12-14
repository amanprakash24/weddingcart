import { NextRequest, NextResponse } from 'next/server';
import { handleApiError } from '@/lib/errors';
import { platformScoped } from '@/lib/ownership/entry';
import { readJsonBody } from '@/lib/readJsonBody';
import { areaService } from '@/services/area.service';
import { teamOnly } from './guard';

// GET  /api/admin/areas?city=Patna — the team's Areas screen for one city: every area, its listings, and listings with no area.
// POST /api/admin/areas { city, name, aliases? } — add an area to the list (refused if the city already has that name or spelling).
async function handleGET(req: NextRequest) {
  const denied = await teamOnly();
  if (denied) return denied;
  try {
    const data = await areaService.forTeam(req.nextUrl.searchParams.get('city') ?? 'Patna');
    return NextResponse.json({ success: true, data }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return handleApiError(err);
  }
}

async function handlePOST(req: NextRequest) {
  const denied = await teamOnly();
  if (denied) return denied;
  try {
    const body = (await readJsonBody(req)) as { city?: unknown; name?: unknown; aliases?: unknown } | null;
    const data = await areaService.create(typeof body?.city === 'string' ? body.city : '', { name: body?.name, aliases: body?.aliases });
    return NextResponse.json({ success: true, data }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}

export const GET = platformScoped(handleGET);
export const POST = platformScoped(handlePOST);
