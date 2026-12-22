'use client';

import { useState } from 'react';
import { buildQuotationShareMessage, formatQuoteDate } from '@/lib/quotation/message';
import { errorMessage } from './useQuotations';
import type { WorkspaceQuotation } from './types';

// The proposal link for the current quotation (docs/wedding-os/08-quotation.md §15). Only a hash is stored, so the link
// is shown exactly once, right after it is created — to share it again, create another one. A link the couple were given never
// stops working (6 Dec 2026): there is no "turn off", and a new link leaves the earlier one working too.
// Nothing is sent from here: staff copy the link into their own WhatsApp message.

export default function CustomerLinkBox({ quotation, customerName, eventDate, eventType, onChanged }: { quotation: WorkspaceQuotation; customerName: string; eventDate: string | null; eventType?: string | null; onChanged: () => void }) {
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<'link' | 'message' | null>(null);

  // While a quote is ready to share, its link is handled by the "Did the WhatsApp message go?" card — not here.
  if (quotation.status === 'READY_TO_SHARE') return null;
  const sentAndValid = quotation.status === 'SENT' && quotation.validUntil !== null && new Date(quotation.validUntil).getTime() > new Date().getTime();
  // Roadmap 1.4: an accepted quotation keeps its link (payments §20, reviews §21), so a lost one can be replaced too.
  const open = sentAndValid || quotation.status === 'ACCEPTED';
  if (!open && !quotation.hasCustomerLink && !quotation.customerViewedAt) return null;

  const call = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    setCopied(null);
    try {
      const res = await fetch(`/api/quotations/${quotation.id}/customer-link`, { method: 'POST' });
      const payload = await res.json();
      if (!res.ok || !payload.success) throw new Error(errorMessage(payload));
      setUrl(payload.data.url);
      onChanged();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const copy = async (what: 'link' | 'message') => {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(what === 'link' ? url : buildQuotationShareMessage({ customerName, eventDate, eventType, quotationNumber: quotation.quotationNumber, url }));
      setCopied(what);
    } catch {
      setCopied(null);
    }
  };

  const buttonClass = 'min-h-[40px] rounded-xl border border-gray-200 px-3.5 text-sm font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-40';

  return (
    <div className="grid gap-2 rounded-xl border border-gray-200 px-3.5 py-3 text-sm" aria-label="Proposal link">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <b className="font-bold text-gray-900">Proposal link</b>
        <span className="text-xs text-gray-500">
          {quotation.customerViewedAt
            ? `Opened by the customer on ${formatQuoteDate(quotation.customerViewedAt)}`
            : quotation.linkOnEarlierVersion
              ? 'The customer’s link (made for an earlier version) now shows this one'
              : quotation.hasCustomerLink
                ? 'Link active · not opened yet'
                : 'No link yet'}
        </span>
      </div>

      {url && (
        <div className="grid gap-1.5">
          <div className="flex gap-2">
            <input readOnly value={url} onFocus={(e) => e.target.select()} className="min-w-0 flex-1 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 font-mono text-xs text-gray-800" aria-label="Proposal link URL" />
            <button type="button" onClick={() => copy('link')} className={buttonClass}>{copied === 'link' ? 'Copied' : 'Copy'}</button>
          </div>
          <button type="button" onClick={() => copy('message')} className={`${buttonClass} justify-self-start`}>
            {copied === 'message' ? 'Message copied' : 'Copy WhatsApp message with link'}
          </button>
          <span className="text-xs text-amber-800">Copy it now and paste it into your WhatsApp message — for safety it is shown only once.</span>
        </div>
      )}

      {open && (
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={busy} onClick={call} className={buttonClass}>
            {quotation.hasCustomerLink ? 'Create another link' : 'Create proposal link'}
          </button>
          {quotation.hasCustomerLink && <span className="self-center text-xs text-gray-500">The link the couple already have keeps working.</span>}
        </div>
      )}
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
    </div>
  );
}
