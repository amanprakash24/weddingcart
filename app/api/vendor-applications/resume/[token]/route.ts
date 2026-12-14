import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { handleApiError } from '@/lib/errors';
import { isRequestRateLimited, recordRequest } from '@/lib/auth/rateLimit';
import { platformScoped } from '@/lib/ownership/entry';
import { readJsonBody } from '@/lib/readJsonBody';
import { vendorApplicationService } from '@/services/vendorApplication.service';

// GET / PUT /api/vendor-applications/resume/[token] — the vendor's own link after "Request info" (vendor registration plan, PR 7).
// No sign-in: the signed link is the permission, and it works only for that one request (lib/vendorApplication/resumeToken.ts).
// It shows no phone or email (a link can be forwarded) and lets the vendor change only what the team may ask for.
const noStore = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' };
const gone = () => NextResponse.json({ success: false, error: 'This link has expired or is no longer in use. Please ask Shaadi Shopping for a new one.' }, { status: 404, headers: noStore });

const block = z.object({
  pricing: z.record(z.string(), z.unknown()).nullable().optional(),
  packages: z.array(z.record(z.string(), z.unknown())).max(20).optional(),
  venue: z.record(z.string(), z.unknown()).nullable().optional(),
  answers: z.record(z.string().max(40), z.unknown()).nullable().optional(),
});
const schema = z.object({
  description: z.string().max(3000).optional(),
  experience: z.string().max(100).optional(),
  instagram: z.string().max(200).optional(),
  website: z.string().max(300).optional(),
  newPhotos: z.array(z.string().trim().url().max(1000)).max(20).optional(),
  categoryBlocks: z.record(z.string().max(64), block).nullable().optional(),
});

function clientIp(req: NextRequest): string {
  return req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
}

async function handleGET(_req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  try {
    const { token } = await params;
    const view = await vendorApplicationService.resumeView(token);
    return view ? NextResponse.json({ success: true, data: view }, { headers: noStore }) : gone();
  } catch (err) {
    return handleApiError(err);
  }
}

async function handlePUT(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  try {
    const limitId = `vendor-resume:${clientIp(req)}`;
    if (await isRequestRateLimited(limitId)) return NextResponse.json({ success: false, error: 'Too many requests. Please try again later.' }, { status: 429, headers: noStore });
    await recordRequest(limitId);
    const { token } = await params;
    const parsed = schema.safeParse(await readJsonBody(req));
    if (!parsed.success) return NextResponse.json({ success: false, error: 'Please check what you entered.' }, { status: 400, headers: noStore });
    const result = await vendorApplicationService.resubmit(token, parsed.data as Parameters<typeof vendorApplicationService.resubmit>[1]);
    return NextResponse.json({ success: true, data: result }, { headers: noStore });
  } catch (err) {
    return handleApiError(err);
  }
}

// Record ownership: this route works as Shaadi Shopping (lib/ownership/entry.ts).
export const GET = platformScoped(handleGET);
export const PUT = platformScoped(handlePUT);
