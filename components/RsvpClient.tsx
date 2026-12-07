'use client';

import { useState } from 'react';
import { GuestRsvpStatus } from '@/generated/prisma/enums';
import { stepCount } from '@/lib/guest/party';

type PublicGuest = {
  name: string; accompanyingGuests: number; childrenCount?: number; rsvpStatus: GuestRsvpStatus;
  functionResponses: { weddingEventId: string; status: GuestRsvpStatus }[];
  wedding: { weddingType: string | null; weddingNumber: string; primaryDate: Date; city: string; couple: { brideName: string | null; groomName: string | null } | null; events: { id: string; type: string; label: string | null; date: Date; startTime: string | null; venueName: string | null; city: string }[] };
};

// 'HALDI' (a function type) reads as 'Haldi'; a label someone typed is shown as written.
const fnName = (raw: string) => (raw === raw.toUpperCase() ? raw.charAt(0) + raw.slice(1).toLowerCase() : raw);

export default function RsvpClient({ token, guest }: { token: string; guest: PublicGuest }) {
  const [status, setStatus] = useState<GuestRsvpStatus>(guest.rsvpStatus);
  const [companions, setCompanions] = useState(guest.accompanyingGuests); // adults with them
  const [kids, setKids] = useState(guest.childrenCount ?? 0); // children with them (7 Dec 2026)
  const [functions, setFunctions] = useState<Record<string, GuestRsvpStatus>>(Object.fromEntries(guest.functionResponses.map((item) => [item.weddingEventId, item.status])));
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const title = [guest.wedding.couple?.brideName, guest.wedding.couple?.groomName].filter(Boolean).join(' & ') || guest.wedding.weddingType || 'Your event';
  // A failed answer says so (it used to fail silently).
  const [error, setError] = useState('');
  const submit = async () => {
    setSaving(true);
    setError('');
    try {
      const response = await fetch(`/api/rsvp/${token}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ rsvpStatus: status, accompanyingGuests: companions, childrenCount: kids, functionResponses: guest.wedding.events.map((event) => ({ weddingEventId: event.id, status: functions[event.id] || GuestRsvpStatus.PENDING })) }) });
      if (response.ok) setSaved(true);
      else setError('Your answer was not saved. Please try again.');
    } catch {
      setError('Could not reach the server. Please check your internet connection and try again.');
    } finally {
      setSaving(false);
    }
  };
  return <main className="min-h-screen bg-[#FFFAF5] px-4 py-10"><div className="mx-auto max-w-lg rounded-3xl bg-white p-6 shadow-sm sm:p-8"><p className="text-xs font-semibold uppercase tracking-[0.2em] text-rose-500">Shaadi Shopping RSVP</p><h1 className="mt-3 text-3xl font-bold text-slate-900">{title}</h1><p className="mt-2 text-sm text-slate-600">{guest.wedding.weddingType || 'Event'} · {new Date(guest.wedding.primaryDate).toLocaleDateString('en-IN')} · {guest.wedding.city}</p><p className="mt-6 text-lg font-semibold text-slate-900">Hi {guest.name}, will you join us?</p><div className="mt-3 grid grid-cols-3 gap-2">{([['ATTENDING', 'Yes'], ['NOT_ATTENDING', 'No'], ['MAYBE', 'Maybe']] as const).map(([value, label]) => <button key={value} onClick={() => setStatus(value)} className={`rounded-xl border px-3 py-3 text-sm font-semibold ${status === value ? 'border-rose-500 bg-rose-50 text-rose-700' : 'border-slate-200 text-slate-600'}`}>{label}</button>)}</div><fieldset className="mt-5"><legend className="text-sm font-medium text-slate-700">Who is coming with you?</legend><div className="mt-2 space-y-2"><RsvpCounter label="Adults" value={companions} onChange={setCompanions} /><RsvpCounter label="Children" value={kids} onChange={setKids} /></div></fieldset>{guest.wedding.events.length > 0 && <div className="mt-6 space-y-3"><h2 className="font-semibold text-slate-900">Which functions will you attend?</h2>{guest.wedding.events.map((event) => <div key={event.id} className="rounded-xl bg-slate-50 p-3"><p className="font-medium text-slate-800">{fnName(event.label || event.type)}</p><p className="text-xs text-slate-500">{new Date(event.date).toLocaleDateString('en-IN')}{event.startTime ? ` · ${event.startTime}` : ''} · {event.venueName || event.city}</p><select value={functions[event.id] || GuestRsvpStatus.PENDING} onChange={(e) => setFunctions({ ...functions, [event.id]: e.target.value as GuestRsvpStatus })} className="mt-2 w-full rounded-lg border border-slate-200 bg-white px-2 py-2 text-sm"><option value="PENDING">Not answered</option><option value="ATTENDING">Yes</option><option value="NOT_ATTENDING">No</option><option value="MAYBE">Maybe</option></select></div>)}</div>}<button onClick={submit} disabled={saving} className="mt-7 w-full rounded-xl bg-rose-600 px-4 py-3 font-semibold text-white disabled:opacity-50">{saving ? 'Saving…' : 'Submit RSVP'}</button>{error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}{saved && <p className="mt-3 text-center text-sm font-medium text-emerald-600">Your RSVP has been saved. Thank you!</p>}</div></main>;
}

function RsvpCounter({ label, value, onChange }: { label: string; value: number; onChange: (n: number) => void }) {
  const btn = 'flex h-11 w-11 items-center justify-center rounded-full border border-slate-200 text-xl font-bold text-rose-700 disabled:opacity-40';
  return (
    <div className="flex items-center justify-between rounded-xl border border-slate-200 px-3 py-1.5">
      <span className="text-sm font-medium text-slate-800">{label}</span>
      <span className="flex items-center gap-3">
        <button type="button" aria-label={`Remove ${label === 'Children' ? 'a child' : 'an adult'}`} disabled={value <= 0} onClick={() => onChange(stepCount(value, -1))} className={btn}>−</button>
        <span aria-live="polite" aria-label={`${label}: ${value}`} className="w-6 text-center text-lg font-semibold tabular-nums">{value}</span>
        <button type="button" aria-label={`Add ${label === 'Children' ? 'a child' : 'an adult'}`} disabled={value >= 20} onClick={() => onChange(stepCount(value, 1))} className={btn}>+</button>
      </span>
    </div>
  );
}
