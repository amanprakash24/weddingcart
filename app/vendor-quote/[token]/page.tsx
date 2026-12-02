import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { isRequestRateLimited, recordRequest } from '@/lib/auth/rateLimit';
import { PROPOSAL_ACTION_LIMIT } from '@/lib/quotation/proposalHttp';
import { NotFoundError } from '@/lib/errors';
import { SHAADI_PHONE, SHAADI_PHONE_DISPLAY } from '@/lib/shaadiContact';
import { platformScoped } from '@/lib/ownership/entry';
import { vendorQuotationService } from '@/services/vendorQuotation.service';
import VendorQuoteClient from '@/components/vendorQuote/VendorQuoteClient';

// The vendor's quotation page (PR B, 2 Dec 2026). The secret token in the URL is the only key. Always fresh, never indexed, and the
// URL is never sent on as a Referer. It shows the vendor only their own lines and amounts.
export const dynamic = 'force-dynamic';

// Generic on purpose: link previews show this title.
export const metadata: Metadata = {
  title: 'Your quotation request — Shaadi Shopping',
  robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
  referrer: 'no-referrer',
};

function Notice({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="flex min-h-[70vh] items-center justify-center bg-[#FFFAF5] px-4 py-16">
      <div className="w-full max-w-md rounded-2xl border border-[#C5A46D]/30 bg-white p-8 text-center shadow-sm">
        <h1 className="text-2xl font-semibold text-[#2A1F1B]" style={{ fontFamily: 'var(--font-playfair, serif)' }}>{title}</h1>
        <div className="mt-3 text-sm leading-relaxed text-[#6B5B4D]">{children}</div>
        <a href={`tel:${SHAADI_PHONE}`} className="mt-6 inline-block rounded-xl bg-[#8B1A4A] px-5 py-3 text-sm font-semibold text-white">Call us · {SHAADI_PHONE_DISPLAY}</a>
      </div>
    </div>
  );
}

async function VendorQuotePage({ params }: { params: Promise<{ token: string }> }) {
  const h = await headers();
  const { token } = await params;
  const ip = h.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  const limitKey = `vendor-quote-view:${ip}`;
  // Only a link that does not work counts towards the limit — opening a valid link is never limited.
  if (await isRequestRateLimited(limitKey, PROPOSAL_ACTION_LIMIT)) {
    return <Notice title="Please try again shortly">Too many requests from this connection. Please wait a few minutes and open the link again.</Notice>;
  }
  const view = await vendorQuotationService.vendorView(token, h.get('user-agent')).catch((err: unknown) => {
    if (err instanceof NotFoundError) return null;
    throw err;
  });
  if (!view) {
    await recordRequest(limitKey);
    return <Notice title="This link is no longer valid">It may have been replaced by a newer one. Please contact us and we will send you the latest.</Notice>;
  }
  return <VendorQuoteClient token={token} initial={view} />;
}

// Record ownership: vendor quotations are Shaadi Shopping's (lib/ownership/entry.ts).
export default platformScoped(VendorQuotePage);
