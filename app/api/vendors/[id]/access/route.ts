import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/auth/session';
import { hasSuperAdmin } from '@/lib/auth/permissions';
import { handleApiError } from '@/lib/errors';
import { platformScoped } from '@/lib/ownership/entry';
import { giveVendorAccess } from '@/services/vendorAccess.service';

// POST /api/vendors/[id]/access { mobile } — the founder gives a vendor with no login its owner's login + its Vivah OS business
// (services/vendorAccess.service.ts). The first code is in this one answer only; it is stored as a hash.
async function handlePOST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  // SUPER_ADMIN only: it makes a way to sign in as that vendor.
  const session = await getSession();
  if (!session?.user?.id) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  if (!hasSuperAdmin(session.user.roles)) return NextResponse.json({ success: false, error: 'Only the founder can give a vendor access' }, { status: 403 });
  try {
    const body = await req.json().catch(() => ({}));
    const result = await giveVendorAccess((await params).id, body?.mobile, session.user.id);
    return NextResponse.json({ success: true, data: result }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return handleApiError(err);
  }
}

// Record ownership: this route works as Shaadi Shopping (lib/ownership/entry.ts).
export const POST = platformScoped(handlePOST);
