import { NextRequest, NextResponse } from 'next/server';
import { requireRole } from '@/lib/auth/session';
import { ADMIN_ROLES } from '@/lib/auth/roles';
import { guestService } from '@/services/guest.service';
import { handleApiError } from '@/lib/errors';
import { platformScoped } from '@/lib/ownership/entry';
import { bulkAddSchema, bulkEditSchema } from '@/lib/guest/bulkInput';
import { readJsonBody } from '@/lib/readJsonBody';

// /api/weddings/[id]/guests/bulk (7 Dec 2026) — the team's wedding workspace: POST add many, PATCH change many. Same rules as the
// couple's route; answers with the result and the whole guest list.
async function run(req: NextRequest, params: Promise<{ id: string }>, kind: 'add' | 'edit') {
  const session = await requireRole(ADMIN_ROLES);
  if (!session) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  try {
    const raw = await readJsonBody(req);
    const { id } = await params;
    const result = kind === 'add' ? await guestService.createMany(id, bulkAddSchema.parse(raw)) : await guestService.updateMany(id, bulkEditSchema.parse(raw));
    return NextResponse.json({ success: true, data: { result, guests: await guestService.listForAdmin(id) } }, { status: kind === 'add' ? 201 : 200 });
  } catch (error) { return handleApiError(error); }
}

const handlePOST = (req: NextRequest, { params }: { params: Promise<{ id: string }> }) => run(req, params, 'add');
const handlePATCH = (req: NextRequest, { params }: { params: Promise<{ id: string }> }) => run(req, params, 'edit');

// Record ownership: this route works as Shaadi Shopping (lib/ownership/entry.ts), like the other staff guest routes.
export const POST = platformScoped(handlePOST);
export const PATCH = platformScoped(handlePATCH);
