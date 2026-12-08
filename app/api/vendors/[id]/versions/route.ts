import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { getSession } from '@/lib/auth/session';
import { hasAdminRole } from '@/lib/auth/permissions';
import { handleApiError } from '@/lib/errors';
import { platformScoped } from '@/lib/ownership/entry';
import { readJsonBody } from '@/lib/readJsonBody';
import { vendorProfileVersionService } from '@/services/vendorProfileVersion.service';

// GET / POST /api/vendors/[id]/versions — a listing's approved public versions (vendor registration plan, PR 8). GET: the team.
// POST { version }: the founder restores it as a new version (the service checks the founder role again).
const noStore = { 'Cache-Control': 'no-store' };

async function team() {
  const session = await getSession();
  return session?.user && hasAdminRole(session.user.roles) ? session.user : null;
}

async function handleGET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!(await team())) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401, headers: noStore });
  try {
    const { id } = await params;
    return NextResponse.json({ success: true, data: await vendorProfileVersionService.list(id) }, { headers: noStore });
  } catch (err) {
    return handleApiError(err);
  }
}

async function handlePOST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await team();
  if (!user?.id) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401, headers: noStore });
  try {
    const { id } = await params;
    const body = await readJsonBody(req);
    const version = Number(body?.version);
    if (!Number.isInteger(version) || version < 1) return NextResponse.json({ success: false, error: 'Choose a version.' }, { status: 400, headers: noStore });
    const now = await vendorProfileVersionService.restore(id, version, user.id);
    try {
      revalidatePath('/venues/[slug]', 'page');
      revalidatePath('/vendors/[slug]', 'page');
    } catch (err) {
      console.error('revalidate after restore failed:', err);
    }
    return NextResponse.json({ success: true, data: { version: now, versions: await vendorProfileVersionService.list(id) } }, { headers: noStore });
  } catch (err) {
    return handleApiError(err);
  }
}

// Record ownership: this route works as Shaadi Shopping (lib/ownership/entry.ts).
export const GET = platformScoped(handleGET);
export const POST = platformScoped(handlePOST);
