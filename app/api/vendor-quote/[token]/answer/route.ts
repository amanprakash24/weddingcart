import type { NextRequest } from 'next/server';
import { proposalError, proposalJson, proposalRateLimited } from '@/lib/quotation/proposalHttp';
import { platformScoped } from '@/lib/ownership/entry';
import { vendorQuotationService } from '@/services/vendorQuotation.service';

// POST /api/vendor-quote/[token]/answer — the vendor answers lines of their quotation (public; the secret token is the only key).
// Body: { answers: [{ lineId, action: 'ACCEPT' | 'PROPOSE' | 'DECLINE', rate?, note? }] }. Rate-limited per IP like the proposal link.
async function handlePOST(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  if (await proposalRateLimited(req)) return proposalJson({ success: false, error: 'Too many attempts — please try again later' }, 429);
  try {
    const body = (await req.json().catch(() => null)) as { answers?: unknown } | null;
    const view = await vendorQuotationService.vendorAnswer((await params).token, body?.answers);
    return proposalJson({ success: true, data: view });
  } catch (err) {
    return proposalError(err);
  }
}

// Record ownership: vendor quotations are Shaadi Shopping's (what it shares with a vendor — lib/ownership/entry.ts).
export const POST = platformScoped(handlePOST);
