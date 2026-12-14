import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/auth/session';
import { hasSuperAdmin } from '@/lib/auth/permissions';
import { handleApiError } from '@/lib/errors';
import { platformScoped } from '@/lib/ownership/entry';
import { vendorApplicationService } from '@/services/vendorApplication.service';

// POST /api/vendor-applications/[id]/restore — the founder (SUPER_ADMIN) brings an archived application back to the status it was
// archived from. The service checks the founder again against the database and records the restore in the history.
const noStore = { 'Cache-Control': 'no-store' };

async function handlePOST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  const actorId = session?.user?.id && hasSuperAdmin(session.user.roles) ? session.user.id : null;
  if (!actorId) return NextResponse.json({ success: false, error: 'Only the founder can restore an application' }, { status: 403, headers: noStore });
  try {
    const { id } = await params;
    const application = await vendorApplicationService.restore(id, actorId);
    if (!application) return NextResponse.json({ success: false, error: 'Not found' }, { status: 404, headers: noStore });
    return NextResponse.json({ success: true, data: { _id: application.id, status: application.status.toLowerCase() } }, { headers: noStore });
  } catch (err) {
    return handleApiError(err);
  }
}

// Record ownership: this route works as Shaadi Shopping (lib/ownership/entry.ts).
export const POST = platformScoped(handlePOST);
