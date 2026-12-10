import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { handleApiError } from '@/lib/errors';
import { platformScoped } from '@/lib/ownership/entry';
import { areaService } from '@/services/area.service';
import { teamOnly } from '../../guard';

// POST /api/admin/areas/[id]/undo-merge — undo "Same as": the area comes back with the listings that were moved.
async function handlePOST(_: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const denied = await teamOnly();
  if (denied) return denied;
  try {
    const { id } = await params;
    const data = await areaService.undoMerge(id);
    revalidatePath('/venues/[slug]', 'page');
    return NextResponse.json({ success: true, data });
  } catch (err) {
    return handleApiError(err);
  }
}

export const POST = platformScoped(handlePOST);
