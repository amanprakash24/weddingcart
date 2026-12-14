import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getSession } from '@/lib/auth/session';
import { hasAdminRole } from '@/lib/auth/permissions';
import { handleApiError } from '@/lib/errors';
import { platformScoped } from '@/lib/ownership/entry';
import { readJsonBody } from '@/lib/readJsonBody';
import { vendorApplicationService } from '@/services/vendorApplication.service';
import { toMediaWire } from '@/lib/vendorApplication/mediaWire';

// POST /api/vendor-applications/[id]/media — the team approves or rejects one photo or the video, approves everything still
// waiting, or picks the cover (vendor registration plan, PR 2). Rules: lib/vendorApplication/media.ts. Answers with the
// application's media as they are now.
const noStore = { 'Cache-Control': 'no-store' };

const schema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('approve'), mediaId: z.string().min(1) }),
  z.object({ action: z.literal('reject'), mediaId: z.string().min(1), reason: z.string().max(2000).default('') }),
  z.object({ action: z.literal('cover'), mediaId: z.string().min(1) }),
  z.object({ action: z.literal('approve_all') }),
]);

async function handlePOST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session?.user || !hasAdminRole(session.user.roles)) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401, headers: noStore });
  try {
    const { id } = await params;
    const parsed = schema.safeParse(await readJsonBody(req));
    if (!parsed.success) return NextResponse.json({ success: false, error: 'Please choose what to do with the photo.' }, { status: 400, headers: noStore });
    const media = await vendorApplicationService.reviewMedia(id, parsed.data, session.user.id ?? null);
    if (!media) return NextResponse.json({ success: false, error: 'Not found' }, { status: 404, headers: noStore });
    return NextResponse.json({ success: true, data: media.map(toMediaWire) }, { headers: noStore });
  } catch (err) {
    return handleApiError(err);
  }
}

// Record ownership: this route works as Shaadi Shopping (lib/ownership/entry.ts).
export const POST = platformScoped(handlePOST);
