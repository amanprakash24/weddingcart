'use client';

// A listing's web address in the admin form (24 Dec 2026). Changing it keeps the old address working: it forwards to the new one
// for families, old links and Google (services/vendorSlug.service.ts). Saved on its own button, not with the rest of the form.
import { useEffect, useState } from 'react';
import { Link2, RefreshCw } from 'lucide-react';
import { toSlug } from '@/lib/listing/slug';
import { SITE_URL } from '@/lib/site/siteUrl';

interface OldAddress { oldSlug: string; changedBy: string | null; createdAt: string }

export default function ListingWebAddress({ vendorId, slug, isVenue, onChanged }: { vendorId: string; slug: string; isVenue: boolean; onChanged: (slug: string) => void }) {
  const base = `${SITE_URL.replace(/^https?:\/\//, '')}/${isVenue ? 'venues' : 'vendors'}/`;
  const [value, setValue] = useState(slug);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [old, setOld] = useState<OldAddress[]>([]);

  useEffect(() => {
    let live = true;
    fetch(`/api/vendors/${vendorId}/slug`)
      .then((r) => r.json())
      .then((d) => { if (live && d.success) setOld(d.data); })
      .catch(() => {});
    return () => { live = false; };
  }, [vendorId, slug]);

  const next = toSlug(value);
  const changed = next.length > 0 && next !== slug;

  async function save() {
    setSaving(true); setError(null); setDone(null);
    try {
      const res = await fetch(`/api/vendors/${vendorId}/slug`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ slug: value }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !d.success) { setError(d.error || 'Could not change the web address. Try again.'); return; }
      setValue(d.data.slug);
      setDone(`Changed. The old address ${base}${d.data.previous} now forwards here.`);
      onChanged(d.data.slug);
    } catch {
      setError('Could not reach the server. Check the connection and try again.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="bg-white rounded-2xl border border-gray-100 shadow-sm p-6">
      <h2 className="font-semibold text-gray-800 flex items-center gap-2"><Link2 className="w-4 h-4 text-amber-500" /> Web address</h2>
      <p className="mt-1 text-sm text-gray-500">The address of this listing&apos;s page. A short one with the name and area is best for Google, e.g. <span className="font-mono">imperial-garden-patna</span>. The old address keeps working and forwards to the new one.</p>
      <label htmlFor="listing-web-address" className="mt-4 block text-sm font-medium text-gray-700">New address</label>
      <div className="mt-1 flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="flex min-w-0 flex-1 items-center rounded-xl border border-gray-200 focus-within:border-amber-400">
          <span className="hidden shrink-0 pl-3 text-sm text-gray-400 sm:inline">{base}</span>
          <input id="listing-web-address" value={value} onChange={(e) => { setValue(e.target.value); setError(null); setDone(null); }}
            className="min-h-11 min-w-0 flex-1 rounded-xl bg-transparent px-3 py-2 text-sm outline-none sm:pl-0" autoComplete="off" spellCheck={false} />
        </div>
        <button type="button" onClick={save} disabled={!changed || saving}
          className="min-h-11 shrink-0 rounded-xl bg-gray-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40 flex items-center justify-center gap-2">
          {saving ? <><RefreshCw className="w-4 h-4 animate-spin" /> Changing…</> : 'Change address'}
        </button>
      </div>
      {changed && !error && <p className="mt-2 text-xs text-gray-500">Will be: <span className="font-mono">{base}{next}</span></p>}
      {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
      {done && <p role="status" className="mt-2 text-sm text-green-700">{done}</p>}
      {old.length > 0 && (
        <div className="mt-4 border-t border-gray-100 pt-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-gray-400">Old addresses (forward here)</p>
          <ul className="mt-1 space-y-1 text-sm text-gray-600">
            {old.map((o) => (
              <li key={o.oldSlug} className="break-all"><span className="font-mono">{base}{o.oldSlug}</span>{o.changedBy ? ` · changed by ${o.changedBy}` : ''} · {new Date(o.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
