'use client';

import { useState } from 'react';
import { GuestRsvpStatus } from '@/generated/prisma/enums';
import { stepCount } from '@/lib/guest/party';
import { mapLink, overallAnswer } from '@/lib/guest/invite';
import { bannerLook } from '@/lib/customer/banner';
import { timeRangeWords, timeWords } from '@/lib/customer/whatsNext';

// The guest's own link (7 Dec 2026, "PR B"): it reads as the couple's invitation — their names on their banner, each function
// they are invited to with the date, time and a map — and asks one simple question per function with big Yes / No / Maybe
// buttons. Made for every guest, including grandparents on a small phone: large text, nothing to type, one button to send.

type Fn = { id: string; type: string; label: string | null; date: Date | string; startTime: string | null; endTime?: string | null; venueName: string | null; venueAddress?: string | null; city: string };
type PublicGuest = {
  name: string; accompanyingGuests: number; childrenCount?: number; rsvpStatus: GuestRsvpStatus;
  functionResponses: { weddingEventId: string; status: GuestRsvpStatus }[];
  wedding: { weddingType: string | null; primaryDate: Date | string; city: string; bannerTheme?: string | null; bannerImageUrl?: string | null; couple: { brideName: string | null; groomName: string | null } | null; events: Fn[] };
};
type Answer = 'PENDING' | 'ATTENDING' | 'NOT_ATTENDING' | 'MAYBE';

const fnName = (raw: string) => (raw === raw.toUpperCase() ? raw.charAt(0) + raw.slice(1).toLowerCase() : raw);
const dayWords = (d: Date | string) => new Intl.DateTimeFormat('en-IN', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Asia/Kolkata' }).format(new Date(d));
const CHOICES: { value: Answer; word: string; on: string }[] = [
  { value: 'ATTENDING', word: 'Yes', on: 'border-emerald-600 bg-emerald-600 text-white' },
  { value: 'NOT_ATTENDING', word: 'No', on: 'border-slate-700 bg-slate-700 text-white' },
  { value: 'MAYBE', word: 'Maybe', on: 'border-amber-500 bg-amber-500 text-white' },
];
const SAID: Record<Answer, string> = { ATTENDING: 'Coming', NOT_ATTENDING: 'Not coming', MAYBE: 'Maybe', PENDING: 'Not answered' };

export default function RsvpClient({ token, guest }: { token: string; guest: PublicGuest }) {
  const events = guest.wedding.events;
  const [single, setSingle] = useState<Answer>(guest.rsvpStatus as Answer); // used only when there are no functions
  const [answers, setAnswers] = useState<Record<string, Answer>>(Object.fromEntries(guest.functionResponses.map((r) => [r.weddingEventId, r.status as Answer])));
  const [adults, setAdults] = useState(guest.accompanyingGuests);
  const [kids, setKids] = useState(guest.childrenCount ?? 0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const answeredBefore = guest.rsvpStatus !== 'PENDING';
  const [done, setDone] = useState(false);

  const names = [guest.wedding.couple?.brideName, guest.wedding.couple?.groomName].filter(Boolean).join(' & ');
  const look = bannerLook({ theme: guest.wedding.bannerTheme ?? null, imageUrl: guest.wedding.bannerImageUrl ?? null });
  const list = events.map((e) => answers[e.id] ?? 'PENDING');
  const overall = events.length ? overallAnswer(list) : single;
  const anyAnswer = events.length ? list.some((a) => a !== 'PENDING') : single !== 'PENDING';
  const someoneComing = overall === 'ATTENDING' || overall === 'MAYBE';

  async function submit() {
    setSaving(true);
    setError('');
    try {
      const res = await fetch(`/api/rsvp/${token}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rsvpStatus: overall,
          accompanyingGuests: someoneComing ? adults : 0,
          childrenCount: someoneComing ? kids : 0,
          functionResponses: events.map((e) => ({ weddingEventId: e.id, status: answers[e.id] ?? 'PENDING' })),
        }),
      });
      if (res.ok) {
        setDone(true);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } else setError('Your answer was not saved. Please try again.');
    } catch {
      setError('Could not reach the server. Please check your internet and try again.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className="min-h-screen bg-[#FFF8F1] px-3 pb-16 pt-4 text-slate-900 sm:px-4 sm:pt-8">
      <div className="mx-auto max-w-lg">
        {/* The couple's banner: their photo or their chosen design */}
        <header className="relative isolate overflow-hidden rounded-[28px] px-6 pb-7 pt-10 text-white shadow-lg" style={look.imageUrl ? undefined : { background: look.background }}>
          {look.imageUrl && (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element -- the couple's own photo */}
              <img src={look.imageUrl} alt="" className="absolute inset-0 -z-20 h-full w-full object-cover" />
              <div aria-hidden className="absolute inset-0 -z-10 bg-[linear-gradient(0deg,rgba(15,23,42,0.88)_0%,rgba(15,23,42,0.5)_60%,rgba(15,23,42,0.25)_100%)]" />
            </>
          )}
          {!look.imageUrl && <div aria-hidden className="absolute inset-0 -z-10 bg-[linear-gradient(0deg,rgba(15,23,42,0.55)_0%,rgba(15,23,42,0)_70%)]" />}
          <p className="text-xs font-bold uppercase tracking-[0.25em] text-white/80">You are invited</p>
          <h1 className="mt-2 font-[family-name:var(--font-playfair)] text-[2.1rem] font-semibold leading-tight sm:text-5xl">{names || 'Our wedding'}</h1>
          <p className="mt-2 text-base text-white/85">{dayWords(events[0]?.date ?? guest.wedding.primaryDate)} · {guest.wedding.city}</p>
        </header>

        {done ? (
          <section className="mt-4 rounded-3xl bg-white p-6 shadow-sm" aria-live="polite">
            <p className="text-2xl font-bold">Thank you, {guest.name.split(' ')[0]}! 🙏</p>
            <p className="mt-2 text-lg text-slate-600">We have told {names || 'the family'} your answer.</p>
            <ul className="mt-4 space-y-2 text-lg">
              {events.length ? events.map((e) => (
                <li key={e.id} className="flex items-center justify-between gap-3 rounded-2xl bg-slate-50 px-4 py-3">
                  <span className="font-semibold">{fnName(e.label || e.type)}</span>
                  <span className="text-slate-600">{SAID[answers[e.id] ?? 'PENDING']}</span>
                </li>
              )) : <li className="rounded-2xl bg-slate-50 px-4 py-3">{SAID[single]}</li>}
            </ul>
            {someoneComing && (adults > 0 || kids > 0) && <p className="mt-3 text-lg text-slate-600">With you: {[adults && `${adults} ${adults === 1 ? 'adult' : 'adults'}`, kids && `${kids} ${kids === 1 ? 'child' : 'children'}`].filter(Boolean).join(', ')}</p>}
            <button type="button" onClick={() => setDone(false)} className="mt-5 min-h-12 w-full rounded-2xl border border-slate-300 text-lg font-semibold">Change my answer</button>
          </section>
        ) : (
          <>
            <section className="mt-4 rounded-3xl bg-white p-5 shadow-sm sm:p-6">
              <p className="text-xl font-semibold">Dear {guest.name},</p>
              <p className="mt-1 text-lg text-slate-600">
                {events.length > 1 ? 'Please tell us which functions you can come to.' : 'Please tell us if you can come.'}
              </p>
              {answeredBefore && <p className="mt-2 rounded-xl bg-amber-50 px-3 py-2 text-base text-amber-900">You answered before. You can change it below.</p>}
            </section>

            {events.length > 0 ? (
              <ol className="mt-3 space-y-3">
                {events.map((e) => {
                  const time = timeRangeWords(e.startTime, e.endTime ?? null) ?? (e.startTime ? timeWords(e.startTime) : null);
                  const place = [e.venueName, e.venueAddress].filter(Boolean).join(', ') || e.city;
                  const map = mapLink(e);
                  const mine = answers[e.id] ?? 'PENDING';
                  return (
                    <li key={e.id} className="rounded-3xl bg-white p-5 shadow-sm">
                      <h2 className="font-[family-name:var(--font-playfair)] text-2xl font-semibold">{fnName(e.label || e.type)}</h2>
                      <p className="mt-1 text-lg">{dayWords(e.date)}</p>
                      {time && <p className="text-lg text-slate-600">{time}</p>}
                      <p className="mt-1 break-words text-lg text-slate-600">{place}</p>
                      {map && <a href={map} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex min-h-11 items-center rounded-full border border-slate-300 px-4 text-base font-semibold text-slate-800">📍 Open in Maps</a>}
                      <fieldset className="mt-4">
                        <legend className="text-base font-semibold text-slate-700">Will you come?</legend>
                        <Choices value={mine} onChange={(a) => setAnswers({ ...answers, [e.id]: a })} name={fnName(e.label || e.type)} />
                      </fieldset>
                    </li>
                  );
                })}
              </ol>
            ) : (
              <section className="mt-3 rounded-3xl bg-white p-5 shadow-sm">
                <fieldset>
                  <legend className="text-lg font-semibold">Will you come?</legend>
                  <Choices value={single} onChange={setSingle} name="the wedding" />
                </fieldset>
              </section>
            )}

            {someoneComing && (
              <section className="mt-3 rounded-3xl bg-white p-5 shadow-sm">
                <fieldset>
                  <legend className="text-lg font-semibold">Who is coming with you?</legend>
                  <p className="text-base text-slate-500">Not counting yourself.</p>
                  <div className="mt-3 space-y-2">
                    <RsvpCounter label="Adults" value={adults} onChange={setAdults} />
                    <RsvpCounter label="Children" value={kids} onChange={setKids} />
                  </div>
                </fieldset>
              </section>
            )}

            <div className="sticky bottom-3 mt-4">
              <button type="button" onClick={submit} disabled={saving || !anyAnswer} className="min-h-14 w-full rounded-2xl bg-rose-600 px-4 text-xl font-bold text-white shadow-lg disabled:bg-rose-300">
                {saving ? 'Sending…' : anyAnswer ? 'Send my answer' : 'Answer above, then send'}
              </button>
              {error && <p role="alert" className="mt-2 rounded-xl bg-red-50 px-3 py-2 text-base text-red-700">{error}</p>}
            </div>
          </>
        )}
        <p className="mt-8 text-center text-sm text-slate-400">Shared with Shaadi Shopping</p>
      </div>
    </main>
  );
}

function Choices({ value, onChange, name }: { value: Answer; onChange: (a: Answer) => void; name: string }) {
  return (
    <div className="mt-2 grid grid-cols-3 gap-2" role="radiogroup" aria-label={`Will you come to ${name}?`}>
      {CHOICES.map((c) => (
        <button key={c.value} type="button" role="radio" aria-checked={value === c.value} onClick={() => onChange(c.value)}
          className={`min-h-14 rounded-2xl border-2 text-lg font-bold ${value === c.value ? c.on : 'border-slate-200 bg-white text-slate-700'}`}>
          {c.word}
        </button>
      ))}
    </div>
  );
}

function RsvpCounter({ label, value, onChange }: { label: string; value: number; onChange: (n: number) => void }) {
  const btn = 'flex h-12 w-12 items-center justify-center rounded-full border-2 border-slate-200 text-2xl font-bold text-rose-700 disabled:opacity-40';
  return (
    <div className="flex items-center justify-between rounded-2xl border border-slate-200 px-4 py-2">
      <span className="text-lg font-semibold text-slate-800">{label}</span>
      <span className="flex items-center gap-3">
        <button type="button" aria-label={`Remove ${label === 'Children' ? 'a child' : 'an adult'}`} disabled={value <= 0} onClick={() => onChange(stepCount(value, -1))} className={btn}>−</button>
        <span aria-live="polite" aria-label={`${label}: ${value}`} className="w-7 text-center text-2xl font-bold tabular-nums">{value}</span>
        <button type="button" aria-label={`Add ${label === 'Children' ? 'a child' : 'an adult'}`} disabled={value >= 20} onClick={() => onChange(stepCount(value, 1))} className={btn}>+</button>
      </span>
    </div>
  );
}
