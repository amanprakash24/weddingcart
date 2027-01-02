import { NextRequest, NextResponse } from 'next/server';
import { refreshListingPages } from '@/lib/listing/refreshPages';
import { handleApiError } from '@/lib/errors';
import { platformScoped } from '@/lib/ownership/entry';
import { readJsonBody } from '@/lib/readJsonBody';
import { checkAreaChoice } from '@/lib/areas/areas';
import { areaService } from '@/services/area.service';
import { teamOnly } from '../guard';

// POST /api/admin/areas/listing { vendorId, areaId? | areaSuggestion? } — set one listing's area from the Areas screen (both empty
// = no area). A new name typed by the team is added to the list.
async function handlePOST(req: NextRequest) {
  const denied = await teamOnly();
  if (denied) return denied;
  try {
    const body = (await readJsonBody(req)) as { vendorId?: unknown; areaId?: unknown; areaSuggestion?: unknown } | null;
    if (typeof body?.vendorId !== 'string') return NextResponse.json({ success: false, error: 'Which listing?' }, { status: 400 });
    const choice = checkAreaChoice({ areaId: body.areaId, areaSuggestion: body.areaSuggestion });
    if (!choice.ok) return NextResponse.json({ success: false, error: choice.error }, { status: 400 });
    const data = await areaService.setForListing(body.vendorId, choice.value);
    refreshListingPages();
    return NextResponse.json({ success: true, data });
  } catch (err) {
    return handleApiError(err);
  }
}

export const POST = platformScoped(handlePOST);
