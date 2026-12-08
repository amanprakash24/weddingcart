import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { getSession } from '@/lib/auth/session';
import { hasAdminRole } from '@/lib/auth/permissions';
import { handleApiError } from '@/lib/errors';
import { platformScoped } from '@/lib/ownership/entry';
import { readJsonBody } from '@/lib/readJsonBody';
import { venuePropertyService } from '@/services/venueProperty.service';
import type { VenueInput } from '@/lib/venue/property';

// GET / PUT /api/vendors/[id]/property — the team's "Property, halls and rooms" for a venue listing (vendor registration plan,
// PR 5b). GET: what is saved, or a proposal from the listing's old text. PUT: the team confirms it; checked in lib/venue/property.ts.
const noStore = { 'Cache-Control': 'no-store' };

async function team() {
  const session = await getSession();
  return session?.user && hasAdminRole(session.user.roles) ? session.user : null;
}

async function handleGET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!(await team())) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401, headers: noStore });
  try {
    const { id } = await params;
    return NextResponse.json({ success: true, data: await venuePropertyService.draft(id) }, { headers: noStore });
  } catch (err) {
    return handleApiError(err);
  }
}

async function handlePUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await team();
  if (!user) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401, headers: noStore });
  try {
    const { id } = await params;
    const body = await readJsonBody(req);
    if (!body || typeof body !== 'object' || Array.isArray(body)) return NextResponse.json({ success: false, error: 'Please check the venue details.' }, { status: 400, headers: noStore });
    const saved = await venuePropertyService.save(id, body as VenueInput, user.id ?? null);
    try {
      revalidatePath('/venues/[slug]', 'page');
    } catch (err) {
      console.error('revalidate after venue property change failed:', err);
    }
    return NextResponse.json({ success: true, data: { ...saved, ...(await venuePropertyService.draft(id)) } }, { headers: noStore });
  } catch (err) {
    return handleApiError(err);
  }
}

// Record ownership: this route works as Shaadi Shopping (lib/ownership/entry.ts).
export const GET = platformScoped(handleGET);
export const PUT = platformScoped(handlePUT);
