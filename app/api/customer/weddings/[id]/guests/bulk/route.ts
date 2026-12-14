import { NextRequest, NextResponse } from 'next/server';
import { requireRole } from '@/lib/auth/session';
import { Role } from '@/lib/auth/roles';
import { guestService } from '@/services/guest.service';
import { handleApiError } from '@/lib/errors';
import { platformScoped } from '@/lib/ownership/entry';
import { asCoupleWedding } from '@/lib/customer/coupleEntry';
import { bulkAddSchema, bulkEditSchema } from '@/lib/guest/bulkInput';
import { readJsonBody } from '@/lib/readJsonBody';

// /api/customer/weddings/[id]/guests/bulk (7 Dec 2026) — the couple, or family who can plan:
//   POST  add many guests at once (pasted list / phone contacts); already-listed ones are skipped
//   PATCH change side, family group or invited functions for many guests
// Both answer with the result and the whole guest list as it now is.
async function run(req: NextRequest, params: Promise<{ id: string }>, kind: 'add' | 'edit') {
  const session = await requireRole([Role.CUSTOMER]);
  if (!session?.user?.id) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  try {
    const raw = await readJsonBody(req);
    const { id } = await params;
    const userId = session.user.id;
    const data = await asCoupleWedding(id, userId, async () => {
      const result = kind === 'add' ? await guestService.createMany(id, bulkAddSchema.parse(raw)) : await guestService.updateMany(id, bulkEditSchema.parse(raw));
      return { result, guests: await guestService.listForClient(id, userId) };
    }, 'plan');
    return NextResponse.json({ success: true, data }, { status: kind === 'add' ? 201 : 200 });
  } catch (error) { return handleApiError(error); }
}

const handlePOST = (req: NextRequest, { params }: { params: Promise<{ id: string }> }) => run(req, params, 'add');
const handlePATCH = (req: NextRequest, { params }: { params: Promise<{ id: string }> }) => run(req, params, 'edit');

export const POST = platformScoped(handlePOST);
export const PATCH = platformScoped(handlePATCH);
