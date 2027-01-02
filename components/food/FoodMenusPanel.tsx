'use client';

import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Printer, Utensils } from 'lucide-react';
import DishPicker from './DishPicker';
import FoodMenuForm from './FoodMenuForm';
import { missing, offered, type Picks } from '@/lib/food/foodMenu';
import type { FoodMenuView, TeamFood } from '@/services/foodMenu.service';

// An event's food menus, for the team and for the venue on its own event (2 Jan 2027): add the menu from a saved card or pasted text, set
// how many dishes this client may choose, check what they sent, confirm, and print the kitchen list.

const dayWords = (ymd: string) => new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${ymd}T00:00:00Z`));
export const btn = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-gray-300 bg-white px-4 text-sm font-semibold text-gray-900 hover:bg-gray-50 disabled:opacity-50';
export const btnMain = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[var(--primary)] px-4 text-sm font-semibold text-white disabled:opacity-50';

const STAGE: Record<FoodMenuView['stage'], (m: FoodMenuView) => { text: string; tone: string }> = {
  NOT_CONFIRMED: () => ({ text: 'Locked: 25% not received yet', tone: 'bg-gray-100 text-gray-800' }),
  NOT_YET: (m) => ({ text: `Opens for the client on ${dayWords(m.opensOn)}`, tone: 'bg-gray-100 text-gray-800' }),
  PREPARING: () => ({ text: 'Set how many they can choose', tone: 'bg-amber-100 text-amber-900' }),
  OPEN: (m) => ({ text: m.status === 'CHANGES_ASKED' ? 'Waiting for the client’s change' : `Client is choosing, last date ${dayWords(m.lastDate)}`, tone: 'bg-blue-50 text-blue-900' }),
  LATE: () => ({ text: 'Last date passed, menu not sent', tone: 'bg-red-50 text-red-800' }),
  SENT: () => ({ text: 'Sent by the client, please check', tone: 'bg-amber-100 text-amber-900' }),
  CONFIRMED: () => ({ text: 'Confirmed', tone: 'bg-green-100 text-green-900' }),
  OVER: () => ({ text: 'Event is over', tone: 'bg-gray-100 text-gray-800' }),
};

function KitchenList({ m, food, client, onDone }: { m: FoodMenuView; food: TeamFood; client: string; onDone: () => void }) {
  useEffect(() => {
    document.body.classList.add('ss-printing');
    window.addEventListener('afterprint', onDone);
    const t = setTimeout(() => window.print(), 50);
    return () => { clearTimeout(t); window.removeEventListener('afterprint', onDone); document.body.classList.remove('ss-printing'); };
  }, [onDone]);
  return createPortal(
    <section className="ss-print-root hidden bg-white p-8 text-black print:block" aria-label="Kitchen list">
      <style>{`@media print { @page { size: A4; margin: 10mm; } body.ss-printing > *:not(.ss-print-root) { display: none !important; } }`}</style>
      <h1 className="text-2xl font-bold">Food menu{m.functionName ? `: ${m.functionName}` : ''}</h1>
      <p className="mt-1 text-base">{client} · {food.weddingNumber} · {dayWords(m.eventDay)}{food.guestCount ? ` · ${food.guestCount.toLocaleString('en-IN')} guests` : ''}</p>
      <p className="text-sm">{m.name}{m.status === 'CONFIRMED' ? ' · Confirmed' : ' · NOT CONFIRMED YET'}</p>
      <table className="mt-4 w-full border-collapse text-base"><tbody>
        {offered(m.sections).map((s) => <tr key={s.title} className="break-inside-avoid border-b border-gray-400 align-top"><th scope="row" className="w-1/3 py-2 pr-4 text-left">{s.title}</th><td className="py-2">{(m.picks[s.title] ?? []).join(', ') || 'Not chosen'}</td></tr>)}
        {m.included.length > 0 && <tr className="border-b border-gray-400 align-top"><th scope="row" className="py-2 pr-4 text-left">Included</th><td className="py-2">{m.included.join(', ')}</td></tr>}
      </tbody></table>
      {m.request && <p className="mt-4 whitespace-pre-line text-base"><b>Special request:</b> {m.request}</p>}
    </section>,
    document.body
  );
}

function OneMenu({ m, food, base, client, onSaved, onEdit }: { m: FoodMenuView; food: TeamFood; base: string; client: string; onSaved: (f: TeamFood) => void; onEdit: () => void }) {
  const [mode, setMode] = useState<'ask' | 'choose' | 'remove' | null>(null);
  const [note, setNote] = useState('');
  const [picks, setPicks] = useState<Picks>(m.picks);
  const [request, setRequest] = useState(m.request ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [printing, setPrinting] = useState(false);
  const donePrinting = useCallback(() => setPrinting(false), []);
  const stage = STAGE[m.stage](m);
  const courses = offered(m.sections);
  const open = m.status === 'CHOOSING' || m.status === 'CHANGES_ASKED';
  const call = async (method: string, body?: Record<string, unknown>) => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`${base}/${m.id}`, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify({ version: m.version, ...body }) : undefined });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) throw new Error(json?.error || 'Could not save. Please try again.');
      setMode(null);
      onSaved(json.data);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save. Please try again.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <li className="space-y-3 rounded-xl border border-gray-200 bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-base font-semibold text-gray-900">{m.functionName ?? 'Whole event'} <span className="text-sm font-normal text-gray-600">· {m.name} · {dayWords(m.eventDay)}</span></p>
        <span className={`rounded-full px-3 py-1 text-sm font-semibold ${stage.tone}`}>{stage.text}</span>
      </div>
      {m.changeRequest && <p role="status" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900"><b>The client asks:</b> {m.changeRequest}</p>}
      {m.teamNote && <p className="text-sm text-gray-700"><b>You asked:</b> {m.teamNote}</p>}
      {open && mode !== 'choose' && <p className="text-sm text-gray-700">{courses.length ? courses.map((s) => `${s.title} ${s.choose}`).join(' · ') : 'No numbers set yet, so the client cannot choose.'}</p>}
      {!open && <DishPicker sections={courses} picks={m.picks} readOnly />}
      {m.request && <p className="whitespace-pre-line text-sm text-gray-800"><b>Special request:</b> {m.request}</p>}

      {mode === 'choose' && (
        <div className="space-y-3">
          <DishPicker sections={courses} picks={picks} onChange={setPicks} />
          <label className="block text-sm font-semibold">Special request<textarea value={request} onChange={(e) => setRequest(e.target.value)} rows={2} maxLength={500} className="mt-1 w-full rounded-xl border border-gray-300 px-3 py-2 text-base font-normal" /></label>
          <div className="flex flex-wrap gap-2"><button type="button" className={btnMain} disabled={busy || missing(courses, picks).length > 0} onClick={() => call('PATCH', { action: 'choose', picks, request })}>Save for the client</button><button type="button" className={btn} onClick={() => setMode(null)}>Cancel</button></div>
        </div>
      )}
      {mode === 'ask' && (
        <div className="space-y-2">
          <label className="block text-sm font-semibold">What should the client change?<textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={500} className="mt-1 w-full rounded-xl border border-gray-300 px-3 py-2 text-base font-normal" /></label>
          <p className="text-sm text-gray-600">The menu opens again for the client, with this note on top.</p>
          <div className="flex flex-wrap gap-2"><button type="button" className={btnMain} disabled={busy || !note.trim()} onClick={() => call('PATCH', { action: 'ask', note })}>Open it for a change</button><button type="button" className={btn} onClick={() => setMode(null)}>Cancel</button></div>
        </div>
      )}
      {mode === 'remove' && <div className="flex flex-wrap items-center gap-2"><p className="text-sm text-gray-800">Remove this menu from the event?</p><button type="button" className={btn} disabled={busy} onClick={() => call('DELETE')}>Yes, remove</button><button type="button" className={btn} onClick={() => setMode(null)}>No</button></div>}
      {!mode && !food.cancelled && (
        <div className="flex flex-wrap gap-2">
          {m.status === 'SENT' && <button type="button" className={btnMain} disabled={busy} onClick={() => call('PATCH', { action: 'confirm' })}>Confirm menu</button>}
          {!open && <button type="button" className={btn} onClick={() => setMode('ask')}>{m.status === 'SENT' ? 'Ask for a change' : 'Open it again'}</button>}
          {m.changeRequest && <button type="button" className={btn} disabled={busy} onClick={() => call('PATCH', { action: 'keep' })}>Keep the menu as it is</button>}
          {!open && <button type="button" className={btn} onClick={() => setPrinting(true)}><Printer className="h-4 w-4" aria-hidden />Print for the kitchen</button>}
          {open && <button type="button" className={btn} onClick={onEdit}>Edit menu and numbers</button>}
          {open && food.booked && courses.length > 0 && <button type="button" className={btn} onClick={() => { setPicks(m.picks); setMode('choose'); }}>Choose for the client</button>}
          {open && <button type="button" className={btn} onClick={() => setMode('remove')}>Remove</button>}
        </div>
      )}
      {error && <p role="alert" className="text-sm font-semibold text-red-700">{error}</p>}
      {printing && <KitchenList m={m} food={food} client={client} onDone={donePrinting} />}
    </li>
  );
}

export default function FoodMenusPanel({ base, client }: { base: string; client: string }) {
  const [food, setFood] = useState<TeamFood | null>(null);
  const [failed, setFailed] = useState(false);
  const [editing, setEditing] = useState<string | null>(null); // a menu's id, or 'new'
  useEffect(() => {
    let live = true;
    fetch(base, { cache: 'no-store' })
      .then((r) => r.json())
      .then((j) => live && (j.success ? setFood(j.data) : setFailed(true)))
      .catch(() => live && setFailed(true));
    return () => { live = false; };
  }, [base]);
  const saved = (f: TeamFood) => { setFood(f); setEditing(null); };
  const canAdd = food && !food.cancelled && (food.menus.length <= food.functions.length);
  return (
    <section id="food" aria-labelledby="food-menus" className="scroll-mt-20 space-y-3 rounded-xl border border-gray-200 bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id="food-menus" className="flex items-center gap-2 text-base font-semibold text-gray-900"><Utensils className="h-5 w-5" aria-hidden />Food menu</h3>
        {canAdd && !editing && <button type="button" className={btnMain} onClick={() => setEditing('new')}>Add food menu</button>}
      </div>
      {failed && <p role="alert" className="text-sm text-red-700">The food menu could not be loaded. Please reload the page.</p>}
      {food && !food.booked && !food.cancelled && <p className="rounded-xl bg-gray-50 p-3 text-sm text-gray-800">Food menu locked: 25% not received yet. You can prepare it now; the client can choose after the 25%.</p>}
      {food && food.menus.length === 0 && !editing && <p className="text-sm text-gray-600">{food.foodBooked ? 'Add the venue’s or caterer’s menu, then set how many dishes this client can choose.' : 'No food menu on this event.'}</p>}
      {food && editing && <FoodMenuForm key={editing} base={base} food={food} menu={food.menus.find((m) => m.id === editing) ?? null} onSaved={saved} onCancel={() => setEditing(null)} />}
      {food && !editing && food.menus.length > 0 && <ul className="space-y-3">{food.menus.map((m) => <OneMenu key={`${m.id}-${m.version}`} m={m} food={food} base={base} client={client} onSaved={saved} onEdit={() => setEditing(m.id)} />)}</ul>}
    </section>
  );
}
