import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireRole } from '@/lib/auth/session';
import { ADMIN_ROLES } from '@/lib/auth/roles';
import { handleApiError, NotFoundError } from '@/lib/errors';
import { platformScoped } from '@/lib/ownership/entry';
import { readJsonBody } from '@/lib/readJsonBody';
import { invitationFolder } from '@/lib/invitations/pages';
import { readInvitation } from '@/lib/invitations/file';
import { invitationSwitchService } from '@/services/invitationSwitch.service';

// Is this digital invitation on? GET says; PUT { on } turns it on or off. Staff only.
type Ctx = { params: Promise<{ slug: string }> };

async function handle(req: NextRequest, { params }: Ctx, change: boolean) {
  const session = await requireRole(ADMIN_ROLES);
  if (!session) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  try {
    const { slug } = await params;
    const folder = invitationFolder(slug);
    if (!folder || (await readInvitation(folder)) === null) throw new NotFoundError('Invitation', slug);
    if (change) await invitationSwitchService.set(slug, z.object({ on: z.boolean() }).parse(await readJsonBody(req)).on, session.user.id ?? null);
    return NextResponse.json({ success: true, data: { on: !(await invitationSwitchService.isOff(slug)) } }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return handleApiError(err);
  }
}

// Record ownership: this route works as Shaadi Shopping (lib/ownership/entry.ts).
export const GET = platformScoped((req: NextRequest, ctx: Ctx) => handle(req, ctx, false));
export const PUT = platformScoped((req: NextRequest, ctx: Ctx) => handle(req, ctx, true));
