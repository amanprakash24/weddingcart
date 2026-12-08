import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/auth/session';
import { hasAdminRole } from '@/lib/auth/permissions';
import { handleApiError } from '@/lib/errors';
import { platformScoped } from '@/lib/ownership/entry';
import { vendorApplicationService } from '@/services/vendorApplication.service';

// GET /api/vendor-applications/[id]/history — who changed this application, when, and why, oldest first (the team).
const noStore = { 'Cache-Control': 'no-store' };

async function handleGET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session?.user || !hasAdminRole(session.user.roles)) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401, headers: noStore });
  try {
    const { id } = await params;
    const events = await vendorApplicationService.history(id);
    if (!events) return NextResponse.json({ success: false, error: 'Not found' }, { status: 404, headers: noStore });
    return NextResponse.json({
      success: true,
      data: events.map((e) => ({ ...e, fromStatus: e.fromStatus?.toLowerCase() ?? null, toStatus: e.toStatus.toLowerCase() })),
    }, { headers: noStore });
  } catch (err) {
    return handleApiError(err);
  }
}

// Record ownership: this route works as Shaadi Shopping (lib/ownership/entry.ts).
export const GET = platformScoped(handleGET);
