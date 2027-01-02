// A listing's web address (24 Dec 2026). GET: its old addresses that still forward. POST { slug }: change it; the old address
// keeps working and forwards permanently (services/vendorSlug.service.ts). Shaadi Shopping staff only, like the rest of the form.
import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { requireAdmin } from '@/lib/adminAuth';
import { getSession } from '@/lib/auth/session';
import { handleApiError } from '@/lib/errors';
import { platformScoped } from '@/lib/ownership/entry';
import { refreshListingPages } from '@/lib/listing/refreshPages';
import { readJsonBody } from '@/lib/readJsonBody';
import { vendorSlugService } from '@/services/vendorSlug.service';

function refresh(slug: string) {
  for (const path of [`/venues/${slug}`, `/vendors/${slug}`]) {
    try {
      revalidatePath(path);
    } catch (err) {
      console.error(`revalidatePath(${path}) failed:`, err);
    }
  }
}

async function handleGET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!(await requireAdmin())) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  try {
    const { id } = await params;
    return NextResponse.json({ success: true, data: await vendorSlugService.listOld(id) });
  } catch (err) {
    return handleApiError(err);
  }
}

async function handlePOST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!(await requireAdmin())) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  try {
    const { id } = await params;
    const body = (await readJsonBody(req)) as { slug?: unknown };
    const session = await getSession();
    const result = await vendorSlugService.change(id, body?.slug, { id: session?.user?.id ?? null, name: session?.user?.name ?? null });
    if (result.changed) {
      refresh(result.previous);
      refresh(result.slug);
      refreshListingPages();
    }
    return NextResponse.json({ success: true, data: result });
  } catch (err) {
    return handleApiError(err);
  }
}

export const GET = platformScoped(handleGET);
export const POST = platformScoped(handlePOST);
