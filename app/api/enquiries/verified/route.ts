import { NextRequest, NextResponse } from 'next/server';
import { verifiedEnquiryService } from '@/services/verifiedEnquiry.service';
import { isRequestRateLimited, recordRequest } from '@/lib/auth/rateLimit';
import { platformScoped } from '@/lib/ownership/entry';
import { readJsonBody } from '@/lib/readJsonBody';
import { handleApiError } from '@/lib/errors';

// Public: the "Check your date" page (app/check-date/[slug]). The enquiry is saved only with the right WhatsApp code
// (services/verifiedEnquiry.service.ts). Throttled per IP like the other public enquiry routes, on top of the per-mobile
// lock on wrong codes. 20 per 15 minutes rather than the usual 5: nothing is saved without a real code, and families on
// the same mobile network can share one address (a mistyped code is a request too).
const RATE_LIMIT_PREFIX = 'verified-enquiry:';
const RATE_LIMIT = { max: 20, windowMinutes: 15 };

function clientIp(req: NextRequest): string {
  const forwarded = req.headers.get('x-forwarded-for');
  return forwarded?.split(',')[0]?.trim() || 'unknown';
}

async function handlePOST(req: NextRequest) {
  try {
    const rateLimitId = `${RATE_LIMIT_PREFIX}${clientIp(req)}`;
    if (await isRequestRateLimited(rateLimitId, RATE_LIMIT)) {
      return NextResponse.json({ success: false, error: 'Too many requests. Please try again later.' }, { status: 429 });
    }
    await recordRequest(rateLimitId);
    const body = await readJsonBody(req);
    const result = await verifiedEnquiryService.submit(body && typeof body === 'object' ? (body as Record<string, unknown>) : {});
    if (!result.ok) return NextResponse.json({ success: false, error: result.error }, { status: result.status });
    return NextResponse.json({ success: true }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}

// Record ownership: this route works as Shaadi Shopping (lib/ownership/entry.ts).
export const POST = platformScoped(handlePOST);
