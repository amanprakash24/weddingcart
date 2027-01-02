'use client';

import { useState } from 'react';
import { Minus, Plus, Trash2 } from 'lucide-react';
import { lastDateOf } from '@/lib/food/foodMenu';
import { isNonVeg, parseMenu } from '@/lib/food/menuScript';
import { STANDARD_MENU_NAME } from '@/lib/food/standardMenu';
import type { FoodMenuView, TeamFood } from '@/services/foodMenu.service';
import { btn, btnMain } from './FoodMenusPanel';

// Add or change an event's food menu (2 Jan 2027). The dishes come from a saved card or pasted text; the numbers are this client's own and
// always start empty, so nobody gets a number the team did not set (founder, 2 Jan: "the card gives the items, I set the counts").

type Row = { title: string; choose: number; dishes: string };
const field = 'min-h-11 w-full rounded-xl border border-gray-300 bg-white px-3 text-base text-gray-900';
const list = (s: string) => s.split('\n').map((d) => d.trim()).filter(Boolean);
const toRows = (sections: { title: string; choose?: number; dishes: string[] }[], keep: boolean): Row[] => sections.map((s) => ({ title: s.title, choose: keep ? (s.choose ?? 0) : 0, dishes: s.dishes.join('\n') }));

export default function FoodMenuForm({ base, food, menu, onSaved, onCancel }: { base: string; food: TeamFood; menu: FoodMenuView | null; onSaved: (f: TeamFood) => void; onCancel: () => void }) {
  const free = [{ id: '', name: 'Whole event', day: food.eventDay }, ...food.functions].filter((f) => !food.menus.some((m) => m.id !== menu?.id && (m.functionId ?? '') === f.id));
  const [fn, setFn] = useState(menu ? (menu.functionId ?? '') : (free[0]?.id ?? ''));
  const day = free.find((f) => f.id === fn)?.day ?? food.eventDay;
  const standard = menu ? null : (food.cards.find((c) => c.name === STANDARD_MENU_NAME) ?? null); // a new menu starts from it
  const [name, setName] = useState(menu?.name ?? standard?.name ?? '');
  const [rows, setRows] = useState<Row[]>(menu ? toRows(menu.sections, true) : standard ? toRows(standard.sections, false) : []);
  const [included, setIncluded] = useState((menu?.included ?? standard?.included ?? []).join('\n'));
  const [lastDate, setLastDate] = useState<string | null>(menu?.lastDate ?? null); // null = 10 days before
  const [openedEarly, setOpenedEarly] = useState(menu?.openedEarly ?? false);
  const [saveCard, setSaveCard] = useState(false);
  const [paste, setPaste] = useState('');
  const [found, setFound] = useState<string | null>(null);
  const [openRow, setOpenRow] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const last = lastDate ?? lastDateOf(day);
  const set = (i: number, patch: Partial<Row>) => setRows((all) => all.map((r, n) => (n === i ? { ...r, ...patch } : r)));
  const count = (i: number, by: number) => set(i, { choose: Math.max(0, Math.min(list(rows[i].dishes).length, rows[i].choose + by)) });

  const readPaste = () => {
    const m = parseMenu(paste);
    if (!m.sections.length) return setFound('No dishes found. Write the course name, then “Choose any One” under it, then one dish on each line.');
    setRows(toRows(m.sections, false));
    setIncluded(m.included.join('\n'));
    setName(m.name ?? ''); // a pasted menu is a different one until it is named
    setSaveCard(true);
    setFound(`Found ${m.sections.length} courses and ${m.sections.reduce((n, s) => n + s.dishes.length, 0)} dishes. Now set how many this client can choose.`);
  };
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const body = { id: menu?.id, version: menu?.version, functionId: fn || null, name, sections: rows.map((r) => ({ title: r.title, choose: r.choose, dishes: list(r.dishes) })), included: list(included), lastDate: last, openedEarly, saveCard };
      const res = await fetch(base, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) throw new Error(json?.error || 'Could not save. Please try again.');
      onSaved(json.data);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save. Please try again.');
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4 rounded-xl border border-gray-200 p-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="text-sm font-semibold">Which function<select value={fn} onChange={(e) => setFn(e.target.value)} className={`${field} mt-1 font-normal`}>{free.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select></label>
        {food.cards.length > 0 && (
          <label className="text-sm font-semibold">Use a saved menu
            <select value="" onChange={(e) => { const c = food.cards.find((x) => x.id === e.target.value); if (!c) return; setRows(toRows(c.sections, false)); setIncluded(c.included.join('\n')); setName(c.name); setSaveCard(false); setFound(`${c.name}: now set how many this client can choose.`); }} className={`${field} mt-1 font-normal`}>
              <option value="">Choose another menu</option>{food.cards.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
        )}
      </div>
      <details className="rounded-xl border border-gray-200 p-3">
        <summary className="min-h-8 cursor-pointer text-sm font-semibold">Paste a new menu (from the venue’s card, or your form script)</summary>
        <label className="sr-only" htmlFor="food-paste">Menu text</label>
        <textarea id="food-paste" value={paste} onChange={(e) => setPaste(e.target.value)} rows={6} spellCheck={false} placeholder={'Dal\nChoose any One\nChana Dal Fry\nDal Makhani'} className="mt-2 w-full rounded-xl border border-gray-300 px-3 py-2 font-mono text-sm" />
        <button type="button" className={`${btn} mt-2`} disabled={!paste.trim()} onClick={readPaste}>Read the items</button>
      </details>
      {found && <p role="status" className="text-sm font-semibold text-gray-900">{found}</p>}

      <label className="block text-sm font-semibold">Menu name<input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="The venue’s or caterer’s name" className={`${field} mt-1 font-normal`} />{saveCard && <span className="mt-1 block font-normal text-gray-600">To change the menu for every new client, name it “{STANDARD_MENU_NAME}”.</span>}</label>

      {rows.length > 0 && (
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-semibold">How many this client can choose</p>
            {rows.some((r) => isNonVeg(r.title) && r.choose > 0) && <button type="button" className={btn} onClick={() => setRows((all) => all.map((r) => (isNonVeg(r.title) ? { ...r, choose: 0 } : r)))}>Pure veg: take out non-veg</button>}
          </div>
          <p className="text-sm text-gray-600">A course left at 0 is not shown to the client.</p>
          <ul className="mt-2 divide-y divide-gray-200">
            {rows.map((r, i) => (
              <li key={i} className="py-2">
                <div className="flex flex-wrap items-center gap-2">
                  <button type="button" aria-expanded={openRow === i} onClick={() => setOpenRow(openRow === i ? null : i)} className="min-h-11 min-w-0 flex-1 basis-40 text-left"><span className={`block text-base font-semibold ${r.choose ? 'text-gray-900' : 'text-gray-600'}`}>{r.title || 'New course'}</span><span className="text-sm text-gray-600 underline">{list(r.dishes).length} dishes</span></button>
                  <div className="flex items-center gap-1">
                    <button type="button" aria-label={`Fewer from ${r.title}`} className={`${btn} w-11 !px-0`} disabled={r.choose === 0} onClick={() => count(i, -1)}><Minus className="h-4 w-4" aria-hidden /></button>
                    <input aria-label={`How many from ${r.title}`} inputMode="numeric" value={r.choose} onChange={(e) => set(i, { choose: Math.min(list(r.dishes).length, Number(e.target.value.replace(/\D/g, '').slice(0, 3)) || 0) })} onFocus={(e) => e.target.select()} className="h-11 w-12 rounded-xl border border-gray-300 text-center text-base font-semibold" />
                    <button type="button" aria-label={`More from ${r.title}`} className={`${btn} w-11 !px-0`} disabled={r.choose >= list(r.dishes).length} onClick={() => count(i, 1)}><Plus className="h-4 w-4" aria-hidden /></button>
                  </div>
                </div>
                {openRow === i && (
                  <div className="mt-2 space-y-2">
                    <label className="block text-sm font-semibold">Course name<input value={r.title} onChange={(e) => set(i, { title: e.target.value })} className={`${field} mt-1 font-normal`} /></label>
                    <label className="block text-sm font-semibold">Dishes, one on each line<textarea value={r.dishes} onChange={(e) => set(i, { dishes: e.target.value, choose: Math.min(r.choose, list(e.target.value).length) })} rows={6} className="mt-1 w-full rounded-xl border border-gray-300 px-3 py-2 text-base font-normal" /></label>
                    <button type="button" className={btn} onClick={() => { setRows((all) => all.filter((_, n) => n !== i)); setOpenRow(null); }}><Trash2 className="h-4 w-4" aria-hidden />Remove this course</button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      <button type="button" className={btn} onClick={() => { setRows((all) => [...all, { title: '', choose: 0, dishes: '' }]); setOpenRow(rows.length); }}>Add a course by hand</button>
      <label className="block text-sm font-semibold">Included for everyone, one on each line<textarea value={included} onChange={(e) => setIncluded(e.target.value)} rows={2} placeholder="Green Salad" className="mt-1 w-full rounded-xl border border-gray-300 px-3 py-2 text-base font-normal" /></label>
      <label className="block text-sm font-semibold sm:max-w-xs">Last date for the client<input type="date" value={last} max={day} onChange={(e) => setLastDate(e.target.value || null)} className={`${field} mt-1 font-normal`} /></label>
      {last < food.today && <p role="alert" className="text-sm font-semibold text-red-700">This last date has passed, so the client cannot choose. Pick a later one.</p>}
      <label className="flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" checked={openedEarly} onChange={(e) => setOpenedEarly(e.target.checked)} style={{ accentColor: 'var(--primary)' }} className="h-5 w-5 shrink-0" />Open it now, before the last month (still needs the 25%)</label>
      <label className="flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" checked={saveCard} onChange={(e) => setSaveCard(e.target.checked)} style={{ accentColor: 'var(--primary)' }} className="h-5 w-5 shrink-0" />Save these dishes as “{name || 'this menu'}” for the next clients</label>
      {error && <p role="alert" className="text-sm font-semibold text-red-700">{error}</p>}
      <div className="flex flex-wrap gap-2"><button type="button" className={btnMain} disabled={busy || rows.length === 0} onClick={save}>{busy ? 'Saving…' : 'Save food menu'}</button><button type="button" className={btn} disabled={busy} onClick={onCancel}>Cancel</button></div>
    </div>
  );
}
