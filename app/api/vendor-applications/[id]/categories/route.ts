import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getSession } from '@/lib/auth/session';
import { hasAdminRole } from '@/lib/auth/permissions';
import { handleApiError } from '@/lib/errors';
import { platformScoped } from '@/lib/ownership/entry';
import { readJsonBody } from '@/lib/readJsonBody';
import { vendorApplicationService } from '@/services/vendorApplication.service';

// POST /api/vendor-applications/[id]/categories — the team corrects a registration's main and "also offer" categories before
// approving it (vendor registration plan, PR 3). Rules: lib/vendorCategories/limits.ts. Recorded in the application's history.
const noStore = { 'Cache-Control': 'no-store' };
const schema = z.object({ primary: z.string().trim().min(1), additional: z.array(z.string().trim().min(1)).max(20).default([]) });

async function handlePOST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session?.user || !hasAdminRole(session.user.roles)) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401, headers: noStore });
  try {
    const { id } = await params;
    const parsed = schema.safeParse(await readJsonBody(req));
    if (!parsed.success) return NextResponse.json({ success: false, error: 'Please choose the main category.' }, { status: 400, headers: noStore });
    const app = await vendorApplicationService.setCategories(id, parsed.data, session.user.id ?? null);
    if (!app) return NextResponse.json({ success: false, error: 'Not found' }, { status: 404, headers: noStore });
    return NextResponse.json({ success: true, data: { categoryId: app.categoryId, additionalCategoryIds: app.additionalCategoryIds } }, { headers: noStore });
  } catch (err) {
    return handleApiError(err);
  }
}

// Record ownership: this route works as Shaadi Shopping (lib/ownership/entry.ts).
export const POST = platformScoped(handlePOST);
