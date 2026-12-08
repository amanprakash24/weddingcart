import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { getSession } from '@/lib/auth/session';
import { hasAdminRole } from '@/lib/auth/permissions';
import { handleApiError } from '@/lib/errors';
import { platformScoped } from '@/lib/ownership/entry';
import { readJsonBody } from '@/lib/readJsonBody';
import { vendorCategoryService } from '@/services/vendorCategory.service';

// GET / PUT /api/vendors/[id]/categories — the team reads and sets the categories a listing is "also" found under (PR 3). The
// primary category is the listing's own, set on the Vendors form. Past the limit needs a reason (lib/vendorCategories/limits.ts).
const noStore = { 'Cache-Control': 'no-store' };
const schema = z.object({ additional: z.array(z.string().trim().min(1)).max(20), reason: z.string().max(2000).optional().nullable() });

async function team() {
  const session = await getSession();
  return session?.user && hasAdminRole(session.user.roles) ? session.user : null;
}

async function handleGET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!(await team())) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401, headers: noStore });
  try {
    const { id } = await params;
    return NextResponse.json({ success: true, data: await vendorCategoryService.forListing(id) }, { headers: noStore });
  } catch (err) {
    return handleApiError(err);
  }
}

async function handlePUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await team();
  if (!user) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401, headers: noStore });
  try {
    const { id } = await params;
    const parsed = schema.safeParse(await readJsonBody(req));
    if (!parsed.success) return NextResponse.json({ success: false, error: 'Please choose the categories.' }, { status: 400, headers: noStore });
    const rows = await vendorCategoryService.setAdditional(id, parsed.data, user.id ?? null);
    // Category pages are cached for an hour; mark them stale so the change shows on the next visit.
    try {
      revalidatePath('/cities/[city]/[category]', 'page');
      revalidatePath('/categories/[slug]', 'page');
    } catch (err) {
      console.error('revalidate after category change failed:', err);
    }
    return NextResponse.json({ success: true, data: rows }, { headers: noStore });
  } catch (err) {
    return handleApiError(err);
  }
}

// Record ownership: this route works as Shaadi Shopping (lib/ownership/entry.ts).
export const GET = platformScoped(handleGET);
export const PUT = platformScoped(handlePUT);
