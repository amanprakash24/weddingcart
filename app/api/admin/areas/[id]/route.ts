import { NextRequest, NextResponse } from 'next/server';
import { refreshListingPages } from '@/lib/listing/refreshPages';
import { handleApiError } from '@/lib/errors';
import { platformScoped } from '@/lib/ownership/entry';
import { readJsonBody } from '@/lib/readJsonBody';
import { areaService } from '@/services/area.service';
import { teamOnly } from '../guard';

// PATCH  /api/admin/areas/[id] { name?, aliases?, approve? } — rename (renames it on its listings), change other spellings, or
//        approve a suggestion. The five areas with their own page keep their name.
// DELETE /api/admin/areas/[id] — remove an area no listing uses (a wrong suggestion).
async function handlePATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const denied = await teamOnly();
  if (denied) return denied;
  try {
    const { id } = await params;
    const body = (await readJsonBody(req)) as { name?: unknown; aliases?: unknown; approve?: unknown } | null;
    const data = await areaService.update(id, { name: body?.name, aliases: body?.aliases, approve: body?.approve });
    refreshListingPages();
    return NextResponse.json({ success: true, data });
  } catch (err) {
    return handleApiError(err);
  }
}

async function handleDELETE(_: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const denied = await teamOnly();
  if (denied) return denied;
  try {
    const { id } = await params;
    return NextResponse.json({ success: true, data: await areaService.remove(id) });
  } catch (err) {
    return handleApiError(err);
  }
}

export const PATCH = platformScoped(handlePATCH);
export const DELETE = platformScoped(handleDELETE);
