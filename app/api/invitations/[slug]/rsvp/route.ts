import { NextRequest, NextResponse } from 'next/server';
import { handleApiError } from '@/lib/errors';
import { isRequestRateLimited, recordRequest } from '@/lib/auth/rateLimit';
import { clientIp } from '@/lib/quotation/proposalHttp';
import { platformScoped } from '@/lib/ownership/entry';
import { readJsonBody } from '@/lib/readJsonBody';
import { invitationRsvpService } from '@/services/invitationRsvp.service';

// The RSVP form of an invitation page (content/invitations/<name>/). Public: GET says only whether the form is on; POST
// { name, phone, coming, adults, children, trap } saves one guest's answer. A family often answers from one Wi-Fi, so the limit is generous.
const HEADERS = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' } as const;
const LIMIT = { max: 40, windowMinutes: 15 } as const;
type Ctx = { params: Promise<{ slug: string }> };

async function handleGET(_req: NextRequest, { params }: Ctx) {
  try {
    return NextResponse.json({ success: true, data: { state: await invitationRsvpService.state((await params).slug) } }, { headers: HEADERS });
  } catch (err) {
    return handleApiError(err);
  }
}

async function handlePOST(req: NextRequest, { params }: Ctx) {
  try {
    const limitId = `invitation-rsvp:${clientIp(req)}`;
    if (await isRequestRateLimited(limitId, LIMIT)) return NextResponse.json({ success: false, error: 'Too many replies from this connection. Please try again in 15 minutes.' }, { status: 429, headers: HEADERS });
    await recordRequest(limitId);
    const body = await readJsonBody(req);
    const input = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
    if (input.trap) return NextResponse.json({ success: true, data: { coming: true } }, { headers: HEADERS }); // a robot filled the hidden box
    const result = await invitationRsvpService.reply((await params).slug, input);
    if (!result.ok) return NextResponse.json({ success: false, error: 'Please check the highlighted fields', fieldErrors: result.errors }, { status: 400, headers: HEADERS });
    return NextResponse.json({ success: true, data: { coming: result.coming } }, { headers: HEADERS });
  } catch (err) {
    return handleApiError(err);
  }
}

// Record ownership: Shaadi Shopping's own invitations (lib/ownership/entry.ts).
export const GET = platformScoped(handleGET);
export const POST = platformScoped(handlePOST);
