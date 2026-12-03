'use client';

import { useCallback, useEffect, useState } from 'react';
import VendorQuotationEditor from '@/components/crm/workspace/VendorQuotationEditor';
import { useWorkspaceMoney } from './MoneyContext';

// Vendor quotations on the wedding (PR B part 2, 2 Dec 2026): every vendor with a live service, and their quotation — started here, or
// the one made at the lead stage that moved to the wedding. An agreed rate becomes the service's fixed vendor price; staff still press
// "Confirmed" once the vendor confirms the date. Vendor money: the coordinator and the founder only.
interface Row {
  vendorId: string;
  vendorName: string;
  services: number;
  enquiryId: string | null;
  lines: number;
  totals: { agreed: number; onTable: number; open: number } | null;
  sentAt: string | null;
  viewedAt: string | null;
}

const inr = (n: number) => `₹${n.toLocaleString('en-IN')}`;

export default function VendorQuotationsPanel({ weddingId, onChanged }: { weddingId: string; onChanged: () => void }) {
  const { vendorMoney } = useWorkspaceMoney();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [open, setOpen] = useState<string | null>(null); // the enquiry open in the editor
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const base = `/api/weddings/${weddingId}/vendor-quotations`;

  const load = useCallback(() => {
    fetch(base)
      .then(async (r) => {
        const body = await r.json().catch(() => ({}));
        if (!r.ok || !body.success) throw new Error(body.error ?? 'Could not load vendor quotations');
        setRows(body.data);
        setError(null);
      })
      .catch((e: Error) => setError(e.message));
  }, [base]);

  useEffect(() => {
    if (!vendorMoney) return;
    const t = setTimeout(load, 0);
    return () => clearTimeout(t);
  }, [load, vendorMoney]);

  if (!vendorMoney) return null;
  if (rows !== null && rows.length === 0 && !error) return null;

  const start = async (vendorId: string) => {
    setBusy(vendorId);
    setError(null);
    try {
      const res = await fetch(base, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ vendorId }) });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body.success) throw new Error(body.issues?.[0]?.message ?? body.error ?? 'Could not start the vendor quotation');
      setOpen(body.data.enquiryId);
      load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <section aria-label="Vendor quotations" className="rounded-2xl border border-gray-100 bg-white p-4 sm:p-5">
      <h2 className="text-[11px] font-bold uppercase tracking-widest text-gray-400">Vendor quotations</h2>
      <p className="mt-1 text-xs text-gray-500">
        Offer our rate per service or ask the vendor’s, on a private link. An agreed rate becomes the service’s vendor price — press <b>Confirmed</b> once they confirm the date.
      </p>
      {error && <p role="alert" className="mt-2 text-sm text-red-600">{error}</p>}
      <ul className="mt-3 divide-y divide-gray-100">
        {(rows ?? []).map((r) => (
          <li key={r.vendorId} className="py-3 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="font-medium text-gray-900">{r.vendorName}</p>
                <p className="text-xs text-gray-500">
                  {r.services} service{r.services === 1 ? '' : 's'}
                  {r.totals ? ` · agreed ${inr(r.totals.agreed)}${r.totals.open ? ` · ${r.totals.open} open` : ''}` : ''}
                  {r.sentAt ? (r.viewedAt ? ' · link opened' : ' · link not opened yet') : r.enquiryId ? ' · not sent yet' : ''}
                </p>
              </div>
              {r.enquiryId ? (
                <button type="button" onClick={() => setOpen(open === r.enquiryId ? null : r.enquiryId)} className="text-xs font-medium text-amber-700 underline underline-offset-2">
                  {open === r.enquiryId ? 'Close' : 'Open vendor quotation'}
                </button>
              ) : (
                <button type="button" disabled={busy === r.vendorId} onClick={() => start(r.vendorId)} className="rounded-lg border border-gray-300 px-3 py-1.5 text-xs font-medium text-gray-800 disabled:opacity-50">
                  {busy === r.vendorId ? 'Starting…' : 'Start vendor quotation'}
                </button>
              )}
            </div>
            {open && open === r.enquiryId && <VendorQuotationEditor enquiryId={open} readOnly={false} onChanged={() => { load(); onChanged(); }} />}
          </li>
        ))}
      </ul>
    </section>
  );
}
