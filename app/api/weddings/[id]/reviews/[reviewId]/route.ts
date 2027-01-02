import { NextRequest, NextResponse } from 'next/server';
import { requireRole } from '@/lib/auth/session';
import { ADMIN_ROLES } from '@/lib/auth/roles';
import { handleApiError } from '@/lib/errors';
import { refreshListingPages } from '@/lib/listing/refreshPages';
import { platformScoped } from '@/lib/ownership/entry';
import { reviewService } from '@/services/review.service';

// PATCH /api/weddings/[id]/reviews/[reviewId] — { status: 'PUBLISHED' | 'HIDDEN' }. Publish puts it on the vendor's public page; Hide
// takes it off (the review is kept). Staff only.
async function handlePATCH(req: NextRequest, { params }: { params: Promise<{ id: string; reviewId: string }> }) {
  const session = await requireRole(ADMIN_ROLES);
  if (!session) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  try {
    const body = await req.json().catch(() => null);
    const { id, reviewId } = await params;
    const data = await reviewService.moderate(id, reviewId, body?.status, session.user.id ?? null);
    refreshListingPages(); // the listing's rating may have changed
    return NextResponse.json({ success: true, data });
  } catch (err) {
    return handleApiError(err);
  }
}

// Record ownership: this route works as Shaadi Shopping (lib/ownership/entry.ts).
export const PATCH = platformScoped(handlePATCH);
