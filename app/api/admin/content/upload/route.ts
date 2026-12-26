import { NextRequest, NextResponse } from 'next/server';
import { contentFounder } from '@/lib/content/founder';
import { contentUploadSignature } from '@/lib/content/uploadSignature';
import { platformScoped } from '@/lib/ownership/entry';
import { readJsonBody } from '@/lib/readJsonBody';

// POST /api/admin/content/upload — { kind: 'image' | 'video' }: a signature for ONE direct browser → Cloudinary upload
// (lib/content/uploadSignature.ts). Founder only.
async function handlePOST(req: NextRequest) {
  const who = await contentFounder();
  if ('refused' in who) return who.refused;
  const body = ((await readJsonBody(req).catch(() => null)) ?? {}) as Record<string, unknown>;
  if (body.kind !== 'image' && body.kind !== 'video') return NextResponse.json({ success: false, error: 'Say image or video' }, { status: 400 });
  if (!process.env.CLOUDINARY_API_SECRET || !process.env.CLOUDINARY_CLOUD_NAME) return NextResponse.json({ success: false, error: 'Uploads are not set up on this server' }, { status: 500 });
  return NextResponse.json({ success: true, data: contentUploadSignature(body.kind) }, { headers: { 'Cache-Control': 'no-store' } });
}

// Record ownership: this route works as Shaadi Shopping (lib/ownership/entry.ts).
export const POST = platformScoped(handlePOST);
