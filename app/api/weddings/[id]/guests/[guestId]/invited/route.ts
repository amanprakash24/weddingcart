import { NextResponse } from 'next/server';
import { requireRole } from '@/lib/auth/session';
import { ADMIN_ROLES } from '@/lib/auth/roles';
import { guestService } from '@/services/guest.service';
import { handleApiError } from '@/lib/errors';
import { platformScoped } from '@/lib/ownership/entry';

// POST — the team tapped WhatsApp to invite / remind this guest from the wedding workspace (7 Dec 2026). Records when.
async function handlePOST(_req: Request, { params }: { params: Promise<{ id: string; guestId: string }> }) {
  const session = await requireRole(ADMIN_ROLES);
  if (!session) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  try { const { id, guestId } = await params; return NextResponse.json({ success: true, data: await guestService.markInvited(id, guestId) }); } catch (error) { return handleApiError(error); }
}

// Record ownership: this route works as Shaadi Shopping (lib/ownership/entry.ts), like the other staff guest routes.
export const POST = platformScoped(handlePOST);
