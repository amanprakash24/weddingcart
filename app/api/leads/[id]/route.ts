import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/auth/session';
import { hasSuperAdmin } from '@/lib/auth/permissions';
import { handleApiError } from '@/lib/errors';
import { platformScoped } from '@/lib/ownership/entry';
import { leadDeletionService } from '@/services/leadDeletion.service';

// DELETE /api/leads/[id] — the older admin screen's "Archive" for a popup lead. Since 6 Dec 2026 a lead is archived, never deleted,
// exactly as "Archive this lead" in the CRM (services/leadDeletion.service.ts): the founder only, a customer record is refused, and
// its history and any shared links are kept.
async function handleDELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  const actor = session?.user?.id && hasSuperAdmin(session.user.roles) ? session.user.id : null;
  if (!actor) return NextResponse.json({ success: false, error: 'Only the founder can archive a lead' }, { status: 403 });
  try {
    const { id } = await params;
    return NextResponse.json({ success: true, data: await leadDeletionService.remove(actor, 'LEAD', id) });
  } catch (err) {
    return handleApiError(err);
  }
}

// Record ownership: this route works as Shaadi Shopping (lib/ownership/entry.ts).
export const DELETE = platformScoped(handleDELETE);
