import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireRole } from '@/lib/auth/session';
import { ADMIN_ROLES } from '@/lib/auth/roles';
import { handleApiError } from '@/lib/errors';
import { isSourceType } from '@/lib/crm/subject';
import { platformScoped } from '@/lib/ownership/entry';
import { readJsonBody } from '@/lib/readJsonBody';
import { eventPreparationService } from '@/services/eventPreparation.service';

// What is ready for this lead's event before it is created: GET it, PUT { brideName, groomName, invitationLink } to save it.
type Ctx = { params: Promise<{ sourceType: string; id: string }> };
const name = z.string().trim().max(80, 'Keep a name under 80 letters').nullish();
const bodySchema = z.object({ brideName: name, groomName: name, invitationLink: z.string().trim().max(300).nullish() });

async function handle(req: NextRequest, { params }: Ctx, save: boolean) {
  const session = await requireRole(ADMIN_ROLES);
  if (!session) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  const { sourceType, id } = await params;
  if (!isSourceType(sourceType)) return NextResponse.json({ success: false, error: 'Invalid sourceType' }, { status: 400 });
  try {
    const data = save ? await eventPreparationService.save(sourceType, id, bodySchema.parse(await readJsonBody(req))) : await eventPreparationService.get(sourceType, id);
    return NextResponse.json({ success: true, data });
  } catch (err) {
    return handleApiError(err);
  }
}

// Record ownership: this route works as Shaadi Shopping (lib/ownership/entry.ts).
export const GET = platformScoped((req: NextRequest, ctx: Ctx) => handle(req, ctx, false));
export const PUT = platformScoped((req: NextRequest, ctx: Ctx) => handle(req, ctx, true));
