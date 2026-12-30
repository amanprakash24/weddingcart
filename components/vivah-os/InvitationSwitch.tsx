'use client';

import { useEffect, useState } from 'react';

// Turns a client's digital invitation off and on (30 Dec 2026). Off: anyone opening the link sees "Your invitation is being prepared".
export default function InvitationSwitch({ slug, onChange }: { slug: string; onChange?: (on: boolean) => void }) {
  const [on, setOn] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const url = `/api/admin/invitations/${encodeURIComponent(slug)}`;

  useEffect(() => {
    let live = true;
    fetch(url)
      .then((r) => r.json())
      .then((b) => { if (live) { if (b.success) { setOn(b.data.on); setError(null); } else { setOn(null); setError('No invitation page was found at this link. Please check it.'); } } })
      .catch(() => { if (live) setError('Could not reach the server. Please try again.'); });
    return () => { live = false; };
  }, [url]);

  const flip = async () => {
    if (on === null || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(url, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ on: !on }) });
      const b = await res.json();
      if (!res.ok || !b.success) throw new Error(b.error ?? 'Could not change it. Please try again.');
      setOn(b.data.on);
      onChange?.(b.data.on);
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
  };

  return (
    <div className="rounded-xl border border-gray-200 bg-white p-3">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-gray-900">Invitation link is {on === null ? '…' : on ? 'on' : 'off'}</p>
          <p className="text-xs text-gray-600">{on === false ? 'Anyone who opens it sees “Your invitation is being prepared”.' : 'Anyone with the link can open the invitation.'}</p>
        </div>
        <button type="button" role="switch" aria-checked={on === true} aria-label="Invitation link" disabled={on === null || busy} onClick={flip} className="flex min-h-[44px] flex-none items-center outline-none focus-visible:ring-2 focus-visible:ring-amber-400 disabled:opacity-50">
          <span className={`relative block h-7 w-12 rounded-full transition-colors ${on ? 'bg-emerald-600' : 'bg-gray-300'}`}>
            <span className={`absolute left-0.5 top-0.5 block h-6 w-6 rounded-full bg-white shadow transition-transform ${on ? 'translate-x-5' : ''}`} />
          </span>
        </button>
      </div>
      {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
    </div>
  );
}
