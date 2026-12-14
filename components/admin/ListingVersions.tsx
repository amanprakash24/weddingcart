'use client';

import { useEffect, useState } from 'react';

// The listing's approved public versions (vendor registration plan, PR 8), newest first. The founder can restore one: that makes a
// NEW version with its content (older versions are never changed). Bookings, quotations, invoices and work orders are untouched.
type Row = { version: number; reason: string; approvedByName: string | null; createdAt: string };

export default function ListingVersions({ vendorId }: { vendorId: string }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [isFounder, setIsFounder] = useState(false);
  const [confirm, setConfirm] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [all, setAll] = useState(false);

  useEffect(() => {
    let live = true;
    fetch(`/api/vendors/${vendorId}/versions`, { cache: 'no-store' }).then((r) => r.json()).then((d) => { if (live && d.success) setRows(d.data); }).catch(() => {});
    fetch('/api/admin/me').then((r) => r.json()).then((d) => { if (live) setIsFounder(d.role === 'super_admin'); }).catch(() => {});
    return () => { live = false; };
  }, [vendorId]);

  if (!rows) return null;

  async function restore(version: number) {
    setBusy(true);
    setNote(null);
    try {
      const res = await fetch(`/api/vendors/${vendorId}/versions`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ version }) });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body.success) return setNote({ ok: false, text: body.error ?? 'Could not restore. Please try again.' });
      setRows(body.data.versions);
      setConfirm(null);
      setNote({ ok: true, text: `Version ${version} restored as version ${body.data.version}. Reload this form to see the restored details.` });
    } catch {
      setNote({ ok: false, text: 'Could not reach the server. Please try again.' });
    } finally {
      setBusy(false);
    }
  }

  const shown = all ? rows : rows.slice(0, 5);
  return (
    <div className="text-xs text-gray-700">
      {rows.length === 0 ? <p className="text-gray-500">No versions yet.</p> : (
        <ul className="divide-y divide-gray-100">
          {shown.map((r, i) => (
            <li key={r.version} className="flex flex-wrap items-center gap-2 py-2">
              <span className="font-semibold text-gray-900">Version {r.version}</span>
              {i === 0 && <span className="rounded-full bg-emerald-50 px-2 text-[10px] font-semibold text-emerald-700">Live</span>}
              <span className="text-gray-600">{r.reason}{r.approvedByName ? ` · ${r.approvedByName}` : ''} · {new Date(r.createdAt).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })}</span>
              {isFounder && i > 0 && (confirm === r.version ? (
                <span className="ml-auto flex items-center gap-2">
                  <span className="text-amber-800">Restore version {r.version} as a new version?</span>
                  <button type="button" disabled={busy} onClick={() => restore(r.version)} className="min-h-8 rounded-full bg-gray-900 px-3 font-semibold text-white disabled:opacity-40">{busy ? 'Restoring…' : 'Restore'}</button>
                  <button type="button" onClick={() => setConfirm(null)} className="min-h-8 rounded-full px-2 text-gray-600">Cancel</button>
                </span>
              ) : (
                <button type="button" onClick={() => { setConfirm(r.version); setNote(null); }} className="ml-auto min-h-8 rounded-full px-3 font-semibold text-indigo-700 hover:bg-indigo-50">Restore…</button>
              ))}
            </li>
          ))}
        </ul>
      )}
      {rows.length > 5 && <button type="button" onClick={() => setAll(!all)} className="mt-1 min-h-8 text-indigo-700">{all ? 'Show fewer' : `Show all ${rows.length}`}</button>}
      {note && <p role={note.ok ? 'status' : 'alert'} className={`mt-1 ${note.ok ? 'text-emerald-700' : 'text-red-600'}`}>{note.text}</p>}
    </div>
  );
}
