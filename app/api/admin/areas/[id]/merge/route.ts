import { NextRequest, NextResponse } from 'next/server';
import { refreshListingPages } from '@/lib/listing/refreshPages';
import { handleApiError } from '@/lib/errors';
import { platformScoped } from '@/lib/ownership/entry';
import { readJsonBody } from '@/lib/readJsonBody';
import { areaService } from '@/services/area.service';
import { teamOnly } from '../../guard';

// POST /api/admin/areas/[id]/merge { intoId } — "Same as": this area is that one. Its listings move there and its name becomes one
// of that area's other spellings. Undone with /undo-merge.
async function handlePOST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const denied = await teamOnly();
  if (denied) return denied;
  try {
    const { id } = await params;
    const body = (await readJsonBody(req)) as { intoId?: unknown } | null;
    const data = await areaService.merge(id, body?.intoId);
    refreshListingPages();
    return NextResponse.json({ success: true, data });
  } catch (err) {
    return handleApiError(err);
  }
}

export const POST = platformScoped(handlePOST);
