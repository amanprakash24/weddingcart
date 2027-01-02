import { NextRequest, NextResponse } from 'next/server';
import { vendorApplicationService } from '@/services/vendorApplication.service';
import { toMediaWire } from '@/lib/vendorApplication/mediaWire';
import { getSession } from '@/lib/auth/session';
import { hasAdminRole } from '@/lib/auth/permissions';
import { handleApiError } from '@/lib/errors';
import type { VendorApplicationWithCategory } from '@/repositories/vendorApplication.repository';
import { platformScoped } from '@/lib/ownership/entry';
import { refreshListingPages } from '@/lib/listing/refreshPages';
import { readJsonBody } from '@/lib/readJsonBody';
import { statusFromWire } from '@/lib/vendorApplication/status';

// GET    /api/vendor-applications/[id] — one application (the team).
// PUT    /api/vendor-applications/[id] — change its status: { status, reason?, message? } (the team). Rules: lib/vendorApplication/status.ts.
// DELETE /api/vendor-applications/[id] — refused (8 Dec 2026): applications are archived with a reason, never erased.
const noStore = { 'Cache-Control': 'no-store' };

function toResponseShape(app: VendorApplicationWithCategory) {
  const { category, media, ...rest } = app;
  return { ...rest, _id: app.id, category: category.name, status: app.status.toLowerCase(), media: (media ?? []).map(toMediaWire) };
}

// The signed-in team member's id, or null.
async function teamMemberId(): Promise<string | null> {
  const session = await getSession();
  return session?.user?.id && hasAdminRole(session.user.roles) ? session.user.id : null;
}

const unauthorized = () => NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });

async function handleGET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!(await teamMemberId())) return unauthorized();
  try {
    const { id } = await params;
    const application = await vendorApplicationService.getById(id);
    if (!application) return NextResponse.json({ success: false, error: 'Not found' }, { status: 404 });
    return NextResponse.json({ success: true, data: toResponseShape(application) });
  } catch (err) {
    console.error('GET /api/vendor-applications/[id] failed:', err);
    return NextResponse.json({ success: false, error: 'Failed to fetch application' }, { status: 500 });
  }
}

async function handlePUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const actorId = await teamMemberId();
  if (!actorId) return unauthorized();
  try {
    const { id } = await params;
    const body = await readJsonBody(req);
    const status = statusFromWire(body.status);
    if (!status) return NextResponse.json({ success: false, error: 'Invalid status' }, { status: 400 });

    const result = await vendorApplicationService.updateStatus(
      id,
      { to: status, reason: typeof body.reason === 'string' ? body.reason : null, message: typeof body.message === 'string' ? body.message : null, acceptNewer: body.acceptNewer === true },
      actorId,
    );
    if (!result) return NextResponse.json({ success: false, error: 'Not found' }, { status: 404 });

    if (result.status === 'APPROVED') refreshListingPages(); // a new or updated listing may now be public
    // On the first approval the vendor's login code comes back once, beside the application — never inside it, never stored.
    // Request info (PR 7): the vendor's signed link comes back with it, for the team's WhatsApp message.
    const { issuedLoginCode, existingLogin, resumePath, ...application } = result;
    return NextResponse.json(
      { success: true, data: toResponseShape(application), ...(issuedLoginCode ? { loginCode: issuedLoginCode } : {}), ...(existingLogin ? { existingLogin: true } : {}), ...(resumePath ? { resumePath } : {}) },
      { headers: noStore }
    );
  } catch (err) {
    return handleApiError(err);
  }
}

async function handleDELETE() {
  if (!(await teamMemberId())) return unauthorized();
  return NextResponse.json(
    { success: false, error: 'Applications are no longer deleted. Archive it with a reason instead; the founder can restore it.' },
    { status: 405, headers: { Allow: 'GET, PUT' } }
  );
}

// Record ownership: this route works as Shaadi Shopping (lib/ownership/entry.ts).
export const GET = platformScoped(handleGET);
export const PUT = platformScoped(handlePUT);
export const DELETE = platformScoped(handleDELETE);
