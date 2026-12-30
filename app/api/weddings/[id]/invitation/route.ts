import { NextRequest, NextResponse } from 'next/server';
import { requireRole } from '@/lib/auth/session';
import { ADMIN_ROLES } from '@/lib/auth/roles';
import { handleApiError } from '@/lib/errors';
import { platformScoped } from '@/lib/ownership/entry';
import { readJsonBody } from '@/lib/readJsonBody';
import { invitationRsvpService } from '@/services/invitationRsvp.service';

// The event's digital invitation: GET whether it takes replies, POST { link } to connect it and take replies, DELETE to stop replies.
type Ctx = { params: Promise<{ id: string }> };

const staff = (work: (id: string, req: NextRequest) => Promise<unknown>) => async (req: NextRequest, { params }: Ctx) => {
  const session = await requireRole(ADMIN_ROLES);
  if (!session) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  try {
    return NextResponse.json({ success: true, data: await work((await params).id, req) });
  } catch (err) {
    return handleApiError(err);
  }
};

// Record ownership: this route works as Shaadi Shopping (lib/ownership/entry.ts).
export const GET = platformScoped(staff((id) => invitationRsvpService.forEvent(id)));
export const POST = platformScoped(staff(async (id, req) => invitationRsvpService.turnOn(id, (await readJsonBody(req))?.link)));
export const DELETE = platformScoped(staff((id) => invitationRsvpService.turnOff(id)));
