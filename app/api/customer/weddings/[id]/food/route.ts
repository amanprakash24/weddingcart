import { NextRequest, NextResponse } from 'next/server';
import { handleApiError } from '@/lib/errors';
import { foodMenuService } from '@/services/foodMenu.service';
import { requireRole } from '@/lib/auth/session';
import { Role } from '@/lib/auth/roles';
import { platformScoped } from '@/lib/ownership/entry';
import { asCoupleWedding } from '@/lib/customer/coupleEntry';

// GET /api/customer/weddings/[id]/food — the food menu in My Wedding (2 Jan 2027). Family may look.
async function handleGET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireRole([Role.CUSTOMER]);
  if (!session?.user?.id) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  try {
    const { id } = await params;
    return NextResponse.json({ success: true, data: await asCoupleWedding(id, session.user.id, () => foodMenuService.forClient(id), 'view') }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return handleApiError(err);
  }
}

export const GET = platformScoped(handleGET);
