import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireRole } from '@/lib/auth/session';
import { Role } from '@/lib/auth/roles';
import { handleApiError, ValidationError } from '@/lib/errors';
import { platformScoped } from '@/lib/ownership/entry';
import { asCoupleWedding } from '@/lib/customer/coupleEntry';
import { deleteBannerPhoto, storeBannerPhoto } from '@/lib/customer/bannerUpload';
import { weddingBannerService } from '@/services/weddingBanner.service';
import { readJsonBody } from '@/lib/readJsonBody';

// /api/customer/weddings/[id]/banner — the couple changes their My Wedding banner background (7 Dec 2026). The couple's own login
// only ('banner' permission); family members get 403.
//   PATCH { theme } — pick a ready design (takes the photo off) · PATCH { removePhoto: true } — back to the design
//   POST  multipart "photo" — upload their own photo (checked, scaled down, stored in our folder)
const patchBody = z.union([z.object({ theme: z.string().max(40) }), z.object({ removePhoto: z.literal(true) })]);
const noStore = { 'Cache-Control': 'no-store' };

async function signedIn() {
  const session = await requireRole([Role.CUSTOMER]);
  return session?.user?.id ?? null;
}

async function handlePATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const userId = await signedIn();
  if (!userId) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  try {
    const input = patchBody.parse(await readJsonBody(req));
    const { id } = await params;
    const { banner, replaced } = await asCoupleWedding(id, userId, () => ('theme' in input ? weddingBannerService.setTheme(id, input.theme) : weddingBannerService.removePhoto(id)), 'banner');
    await deleteBannerPhoto(replaced);
    return NextResponse.json({ success: true, data: banner }, { headers: noStore });
  } catch (error) {
    return handleApiError(error);
  }
}

async function handlePOST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const userId = await signedIn();
  if (!userId) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  try {
    const { id } = await params;
    // Check the person may change it BEFORE storing anything.
    await asCoupleWedding(id, userId, async () => null, 'banner');
    const form = await req.formData().catch(() => { throw new ValidationError('Choose a photo to upload'); });
    const url = await storeBannerPhoto(form.get('photo'));
    const saved = await asCoupleWedding(id, userId, () => weddingBannerService.setPhoto(id, url), 'banner').catch(async (e) => {
      await deleteBannerPhoto(url); // not saved: do not leave the file behind
      throw e;
    });
    await deleteBannerPhoto(saved.replaced);
    return NextResponse.json({ success: true, data: saved.banner }, { headers: noStore });
  } catch (error) {
    return handleApiError(error);
  }
}

export const PATCH = platformScoped(handlePATCH);
export const POST = platformScoped(handlePOST);
