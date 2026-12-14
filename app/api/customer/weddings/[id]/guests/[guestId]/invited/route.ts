import { NextResponse } from 'next/server';
import { requireRole } from '@/lib/auth/session';
import { Role } from '@/lib/auth/roles';
import { guestService } from '@/services/guest.service';
import { handleApiError } from '@/lib/errors';
import { platformScoped } from '@/lib/ownership/entry';
import { asCoupleWedding } from '@/lib/customer/coupleEntry';

// POST — the couple (or family who can plan) tapped WhatsApp to invite / remind this guest (7 Dec 2026). Records when.
async function handlePOST(_req: Request, { params }: { params: Promise<{ id: string; guestId: string }> }) {
  const session = await requireRole([Role.CUSTOMER]);
  if (!session?.user?.id) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  try {
    const { id, guestId } = await params;
    const data = await asCoupleWedding(id, session.user.id, () => guestService.markInvited(id, guestId), 'plan');
    return NextResponse.json({ success: true, data });
  } catch (error) { return handleApiError(error); }
}

export const POST = platformScoped(handlePOST);
