'use client';

import { useCallback, useEffect, useState } from 'react';
import { Lock, Utensils } from 'lucide-react';
import DishPicker from '@/components/food/DishPicker';
import { missing, type Picks } from '@/lib/food/foodMenu';
import type { ClientPortalEvent } from '@/services/clientPortal.service';
import type { ClientFood } from '@/services/foodMenu.service';

// My Wedding → Food (2 Jan 2027). Each function's menu: locked until the booking is confirmed and the event is a month away, then the
// couple choose and send; family may look. The server decides every stage and checks every choice again (services/foodMenu.service.ts).

const dayWords = (ymd: string) => new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${ymd}T00:00:00Z`));
const card = 'os-glass rounded-[22px] border bg-white p-5 sm:p-6';
const primary = 'inline-flex min-h-12 items-center justify-center rounded-full bg-[var(--primary)] px-6 text-base font-bold text-white disabled:cursor-not-allowed disabled:bg-[#D1D5DB] disabled:text-[#374151]';
const second = 'inline-flex min-h-12 items-center justify-center rounded-full border border-[var(--color-border-default)] bg-white px-5 text-base font-bold text-[var(--color-text-primary)] disabled:opacity-60';

function lockedWords(m: ClientFood): string | null {
  if (m.stage === 'NOT_CONFIRMED') return 'Your menu selection will open once your booking is confirmed.';
  if (m.stage === 'NOT_YET') return `Your menu selection will open on ${dayWords(m.opensOn)}.`;
  if (m.stage === 'PREPARING') return 'Your menu is being prepared. It will appear here soon.';
  if (m.stage === 'LATE') return 'The last date has passed. Please contact our team to complete your menu.';
  return null;
}

function OneMenu({ m, base, canChoose, onSaved }: { m: ClientFood; base: string; canChoose: boolean; onSaved: (all: ClientFood[]) => void }) {
  const [picks, setPicks] = useState<Picks>(m.picks);
  const [request, setRequest] = useState(m.request ?? '');
  const [asking, setAsking] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const locked = lockedWords(m);
  const left = missing(m.sections, picks);
  const act = async (action: string, body: Record<string, unknown>, done: string) => {
    setBusy(action);
    setMessage(null);
    try {
      const res = await fetch(`${base}/${m.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, version: m.version, ...body }) });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) throw new Error(json?.error || 'Could not save. Please try again.');
      setMessage({ ok: true, text: done });
      setAsking(false);
      onSaved(json.data);
    } catch (e) {
      setMessage({ ok: false, text: e instanceof Error ? e.message : 'Could not save. Please try again.' });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-4">
      {m.functionName && <h3 className="text-lg font-bold">{m.functionName} <span className="text-sm font-normal text-[var(--color-text-muted)]">· {dayWords(m.eventDay)}</span></h3>}
      {locked && (
        <p className="flex items-center gap-3 rounded-2xl bg-white/80 p-4 text-base text-[var(--color-text-secondary)]">
          {m.stage !== 'PREPARING' && <Lock className="h-5 w-5 shrink-0" aria-hidden />}{locked}
        </p>
      )}
      {m.stage === 'OPEN' && (
        <>
          {m.teamNote ? <p role="status" className="rounded-2xl bg-[#FEF3C7] p-4 text-base text-[#78350F]"><b>Please change:</b> {m.teamNote}</p>
            : <p className="rounded-2xl bg-[#FEF3C7] p-4 text-base text-[#78350F]">Please choose your dishes by <b>{dayWords(m.lastDate)}</b>.</p>}
          {canChoose ? <DishPicker sections={m.sections} picks={picks} onChange={setPicks} /> : <><p className="text-sm text-[var(--color-text-secondary)]">The couple choose the menu. You can see it here.</p><DishPicker sections={m.sections} picks={m.picks} readOnly /></>}
        </>
      )}
      {(m.stage === 'SENT' || m.stage === 'CONFIRMED') && (
        <>
          <p role="status" className={`rounded-2xl p-4 text-base font-semibold ${m.stage === 'CONFIRMED' ? 'bg-[#DCF3E5] text-[#14532D]' : 'bg-[#FEF3C7] text-[#78350F]'}`}>{m.stage === 'CONFIRMED' ? 'Your menu is confirmed.' : 'Your menu is sent. We will confirm it soon.'}</p>
          <DishPicker sections={m.sections} picks={m.picks} readOnly />
          {m.request && <p className="text-base"><b>Special request:</b> <span className="whitespace-pre-line">{m.request}</span></p>}
        </>
      )}
      {m.included.length > 0 && <p className="text-base text-[var(--color-text-secondary)]"><b>Included:</b> {m.included.join(', ')}</p>}

      {m.stage === 'OPEN' && canChoose && (
        <>
          <label className="block text-base font-semibold">Special request (optional)
            <textarea value={request} onChange={(e) => setRequest(e.target.value)} maxLength={500} rows={2} placeholder="For example: less spicy for elders" className="mt-2 w-full rounded-xl border border-[var(--color-border-default)] bg-white px-3 py-2 text-base font-normal" />
          </label>
          <p className="text-sm text-[var(--color-text-secondary)]">{left.length ? `Still to choose: ${left.map((l) => `${l.title} (${l.left})`).join(', ')}` : 'All chosen. You can send your menu now.'}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={left.length > 0 || !!busy} onClick={() => act('send', { picks, request }, 'Your menu is sent.')} className={primary}>{busy === 'send' ? 'Sending…' : 'Send my menu'}</button>
            <button type="button" disabled={!!busy} onClick={() => act('save', { picks, request }, 'Saved. You can finish it later.')} className={second}>{busy === 'save' ? 'Saving…' : 'Save for later'}</button>
          </div>
        </>
      )}
      {m.canTakeBack && canChoose && <button type="button" disabled={!!busy} onClick={() => act('take-back', {}, 'You can change your menu now. Send it again when you are done.')} className={second}>Change my menu</button>}
      {m.stage === 'CONFIRMED' && m.changeRequest && <p className="text-base text-[#78350F]">You asked: “{m.changeRequest}”. We will get back to you.</p>}
      {m.stage === 'CONFIRMED' && !m.changeRequest && canChoose && (asking ? (
        <div className="space-y-2">
          <label className="block text-base font-semibold">What would you like to change?
            <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} rows={2} className="mt-2 w-full rounded-xl border border-[var(--color-border-default)] bg-white px-3 py-2 text-base font-normal" />
          </label>
          <div className="flex flex-wrap gap-2"><button type="button" disabled={!note.trim() || !!busy} onClick={() => act('ask-change', { note }, 'Your request is sent.')} className={primary}>Send request</button><button type="button" onClick={() => setAsking(false)} className={second}>Cancel</button></div>
        </div>
      ) : <button type="button" onClick={() => setAsking(true)} className={second}>Ask for a change</button>)}
      {message && <p role={message.ok ? 'status' : 'alert'} className={`text-base font-semibold ${message.ok ? 'text-[#15803D]' : 'text-[#B91C1C]'}`}>{message.text}</p>}
    </div>
  );
}

export default function CoupleFood({ event, onMenus }: { event: ClientPortalEvent; onMenus: (menus: ClientFood[]) => void }) {
  const base = `/api/customer/weddings/${event.id}/food`;
  const [menus, setMenus] = useState<ClientFood[] | null>(null);
  const [error, setError] = useState(false);
  const show = useCallback((all: ClientFood[]) => { setMenus(all); onMenus(all); }, [onMenus]);
  useEffect(() => {
    let live = true;
    fetch(base, { cache: 'no-store' })
      .then((r) => r.json())
      .then((j) => { if (live) { if (j.success) show(j.data); else setError(true); } })
      .catch(() => live && setError(true));
    return () => { live = false; };
  }, [base, show]);
  if (!error && (!menus || menus.length === 0)) return null; // nothing booked to eat: no section
  return (
    <section id="food" aria-labelledby="c-food" className={`${card} scroll-mt-4 space-y-6`}>
      <h2 id="c-food" className="flex items-center gap-2 text-[17px] font-bold"><Utensils className="h-5 w-5 text-[var(--color-primary-text)]" aria-hidden />Food menu</h2>
      {error && <p role="alert" className="text-base text-[#B91C1C]">Your food menu could not be loaded. Please reload the page.</p>}
      {menus?.map((m) => <OneMenu key={`${m.id}-${m.stage}`} m={m} base={base} canChoose={event.access.role === 'OWNER' && event.status !== 'CANCELLED'} onSaved={show} />)}
    </section>
  );
}
