import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/auth/session';
import { hasSuperAdmin } from '@/lib/auth/permissions';
import { handleApiError } from '@/lib/errors';
import { isSourceType } from '@/lib/crm/subject';
import { platformScoped } from '@/lib/ownership/entry';
import { leadDeletionService } from '@/services/leadDeletion.service';

// POST /api/crm/leads/[sourceType]/[id]/restore — put an archived lead back into the lead lists, exactly as it was.
// The founder (SUPER_ADMIN) only, like archiving; the service checks that again against the database.
const noStore = { headers: { 'Cache-Control': 'no-store' } };
type Ctx = { params: Promise<{ sourceType: string; id: string }> };

async function handlePOST(_req: NextRequest, { params }: Ctx) {
  const session = await getSession();
  const actor = session?.user?.id && hasSuperAdmin(session.user.roles) ? session.user.id : null;
  if (!actor) return NextResponse.json({ success: false, error: 'Only the founder can restore a lead' }, { status: 403, ...noStore });
  const { sourceType, id } = await params;
  if (!isSourceType(sourceType)) return NextResponse.json({ success: false, error: 'Invalid sourceType' }, { status: 400, ...noStore });
  try {
    return NextResponse.json({ success: true, data: await leadDeletionService.restore(actor, sourceType, id) }, noStore);
  } catch (err) {
    return handleApiError(err);
  }
}

// Record ownership: works as Shaadi Shopping (lib/ownership/entry.ts).
export const POST = platformScoped(handlePOST);
