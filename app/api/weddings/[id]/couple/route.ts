import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireRole } from '@/lib/auth/session';
import { ADMIN_ROLES } from '@/lib/auth/roles';
import { weddingWorkspaceService } from '@/services/weddingWorkspace.service';
import { handleApiError } from '@/lib/errors';
import { platformScoped } from '@/lib/ownership/entry';
import { readJsonBody } from '@/lib/readJsonBody';

const bodySchema = z.object({
  // An empty value clears it (19 Dec 2026: names could be changed but never removed)
  brideName: z.string().trim().max(80, 'Keep a name under 80 letters').optional(),
  bridePhone: z.string().trim().max(20, 'That phone number is too long').optional(),
  groomName: z.string().trim().max(80, 'Keep a name under 80 letters').optional(),
  groomPhone: z.string().trim().max(20, 'That phone number is too long').optional(),
  preferredLanguage: z.string().trim().min(1).optional(),
  preferences: z.string().trim().min(1).optional(),
});

async function handlePATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireRole(ADMIN_ROLES);
  if (!session) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  const { id } = await params;
  try {
    const body = bodySchema.parse(await readJsonBody(req));
    const couple = await weddingWorkspaceService.upsertCouple(id, body, session.user.id ?? null);
    return NextResponse.json({ success: true, data: couple });
  } catch (err) {
    return handleApiError(err);
  }
}

// Record ownership: this route works as Shaadi Shopping (lib/ownership/entry.ts).
export const PATCH = platformScoped(handlePATCH);
