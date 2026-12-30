'use client';

import { useEffect, useState } from 'react';
import type { EventPreparation } from '@/services/eventPreparation.service';
import InvitationSwitch from '@/components/vivah-os/InvitationSwitch';
import { eventPeopleWords } from '@/lib/wedding/eventNames';

const input = 'min-h-[44px] w-full min-w-0 rounded-xl border border-gray-200 bg-gray-50 px-3 text-sm text-gray-900 outline-none focus:border-amber-400 focus:bg-white';
const label = 'grid gap-1 text-xs font-medium text-gray-600';

// Everything staff can get ready before the confirmation payment (30 Dec 2026). Nothing reaches the customer from here: the event, its
// guest replies and their sign-in start only when the payment is recorded.
export default function PrepareEventBox({ basePath, eventType }: { basePath: string; eventType: string | null }) {
  const words = eventPeopleWords(eventType);
  const [saved, setSaved] = useState<EventPreparation | null>(null);
  const [form, setForm] = useState({ brideName: '', groomName: '', invitationLink: '' });
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  const take = (p: EventPreparation) => {
    setSaved(p);
    setForm({ brideName: p.brideName ?? '', groomName: p.groomName ?? '', invitationLink: p.invitationSlug ? `www.shaadishopping.com/invitations/${p.invitationSlug}` : '' });
  };

  useEffect(() => {
    let live = true;
    fetch(`${basePath}/preparation`)
      .then((r) => r.json())
      .then((b) => { if (live) { if (b.success) take(b.data); else setNote({ ok: false, text: b.error ?? 'Could not load this box.' }); } })
      .catch(() => { if (live) setNote({ ok: false, text: 'Could not reach the server. Please try again.' }); });
    return () => { live = false; };
  }, [basePath]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setNote(null);
    try {
      const res = await fetch(`${basePath}/preparation`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(form) });
      const b = await res.json();
      if (!res.ok || !b.success) throw new Error(b.error ?? 'Could not save. Please try again.');
      take(b.data);
      setNote({ ok: true, text: 'Saved. It goes into the event when the confirmation payment is recorded.' });
    } catch (err) {
      setNote({ ok: false, text: (err as Error).message });
    }
    setBusy(false);
  };

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));
  return (
    <section aria-label="Get the event ready" className="rounded-2xl border border-gray-100 bg-white p-4 sm:p-5">
      <h2 className="text-base font-bold text-gray-900">Get the event ready</h2>
      <p className="mt-1 text-sm text-gray-600">Fill this in now. When the confirmation payment is recorded, the event starts with it and you only send the customer their link and code.</p>
      <form onSubmit={save} className="mt-3 grid gap-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className={label}>{words.first} name<input value={form.brideName} onChange={set('brideName')} maxLength={80} disabled={!saved} className={input} /></label>
          <label className={label}>{words.second} name{words.secondOptional ? ' (optional)' : ''}<input value={form.groomName} onChange={set('groomName')} maxLength={80} disabled={!saved} className={input} /></label>
        </div>
        <label className={label}>Digital invitation link (if there is one)<input value={form.invitationLink} onChange={set('invitationLink')} placeholder="www.shaadishopping.com/invitations/asha-ravi" disabled={!saved} className={input} /></label>
        {saved?.invitationSlug && <a href={`/invitations/${saved.invitationSlug}`} target="_blank" rel="noopener noreferrer" className="justify-self-start text-sm font-semibold text-gray-700 underline underline-offset-4">Check the invitation</a>}
        <p className="text-xs text-gray-500">Functions, services and tasks come from the accepted quotation by themselves. The invitation shows its RSVP form once its link is saved here; guests can send replies when the event starts.</p>
        <button type="submit" disabled={busy || !saved} className="min-h-[44px] justify-self-start rounded-xl bg-gray-900 px-5 text-sm font-semibold text-white disabled:opacity-50">{busy ? 'Saving…' : 'Save'}</button>
        {saved?.invitationSlug && <InvitationSwitch key={saved.invitationSlug} slug={saved.invitationSlug} />}
        {note && <p role={note.ok ? 'status' : 'alert'} className={`text-sm ${note.ok ? 'text-emerald-700' : 'text-red-700'}`}>{note.text}</p>}
      </form>
    </section>
  );
}
