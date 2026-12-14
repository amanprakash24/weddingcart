import { NextResponse } from 'next/server';
import { getSession } from '@/lib/auth/session';
import { hasSuperAdmin } from '@/lib/auth/permissions';
import { handleApiError } from '@/lib/errors';
import { platformScoped } from '@/lib/ownership/entry';
import { listVendorSignIns } from '@/services/vendorSignIns.service';

// GET /api/admin/vendor-sign-ins — the founder's sign-in list on the Vendors page: every vendor, the mobile that signs in for it,
// whether it has a code, when and by whom it was set, and its last sign-in. Never a code: only a hash is stored. A new code is made
// per vendor with POST /api/vendors/[id]/login-code, which shows it once. SUPER_ADMIN only, like making a code.
async function handleGET() {
  const session = await getSession();
  if (!session?.user) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  if (!hasSuperAdmin(session.user.roles ?? [])) return NextResponse.json({ success: false, error: 'Only the founder can see vendor sign-ins' }, { status: 403 });
  try {
    return NextResponse.json({ success: true, data: await listVendorSignIns() }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return handleApiError(err);
  }
}

// Record ownership: this route works as Shaadi Shopping (lib/ownership/entry.ts).
export const GET = platformScoped(handleGET);
