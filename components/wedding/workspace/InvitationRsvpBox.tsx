'use client';

import { useCallback, useEffect, useState } from 'react';
import InvitationSwitch from '@/components/vivah-os/InvitationSwitch';

type State = { slug: string | null; open: boolean };
const button = 'min-h-[44px] rounded-full border border-gray-200 bg-white px-4 text-sm font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50';

// Connects the event's digital invitation (30 Dec 2026): guests answer on the invitation itself and appear in the guest list below.
export default function InvitationRsvpBox({ weddingId }: { weddingId: string }) {
  const [data, setData] = useState<State | null>(null);
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const call = useCallback(async (method: 'GET' | 'POST' | 'DELETE', body?: unknown) => {
    setBusy(true);
    try {
      const res = await fetch(`/api/weddings/${weddingId}/invitation`, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
      const payload = await res.json();
      if (!res.ok || !payload.success) throw new Error(payload.error ?? 'Something went wrong. Please try again.');
      setData(payload.data);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }, [weddingId]);

  useEffect(() => {
    const t = setTimeout(() => call('GET'), 0);
    return () => clearTimeout(t);
  }, [call]);

  if (!data && !error) return null;
  return (
    <section className="mb-4 rounded-2xl border border-gray-100 bg-white p-4" aria-label="Invitation RSVP">
      <h3 className="text-sm font-bold text-gray-900">Invitation RSVP</h3>
      {data?.slug ? (
        <div className="mt-1 flex flex-wrap items-center justify-between gap-3">
          <p className="min-w-0 break-words text-sm text-gray-600">
            {data.open ? 'Guests can answer on' : 'Replies are stopped on'}{' '}
            <a href={`/invitations/${data.slug}`} target="_blank" rel="noopener noreferrer" className="font-semibold underline underline-offset-4">/invitations/{data.slug}</a>
            {data.open ? '. Their replies appear in this guest list.' : '.'}
          </p>
          <button type="button" disabled={busy} className={button} onClick={() => (data.open ? call('DELETE') : call('POST', { link: data.slug }))}>{data.open ? 'Stop replies' : 'Take replies again'}</button>
        </div>
      ) : (
        <form className="mt-1 grid gap-2" onSubmit={(e) => { e.preventDefault(); call('POST', { link }); }}>
          <label className="grid gap-1.5 text-sm text-gray-600">
            Paste the digital invitation’s link. Guests then answer on the invitation, and their replies come into this list.
            <input value={link} onChange={(e) => setLink(e.target.value)} placeholder="www.shaadishopping.com/invitations/asha-ravi" className="min-h-[44px] w-full min-w-0 rounded-xl border border-gray-200 px-3 text-sm outline-none focus:border-amber-400" />
          </label>
          <button type="submit" disabled={busy || !link.trim()} className={`${button} justify-self-start`}>{busy ? 'Saving…' : 'Turn on RSVP'}</button>
        </form>
      )}
      {data?.slug && <div className="mt-3"><InvitationSwitch key={data.slug} slug={data.slug} /></div>}
      {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
    </section>
  );
}
