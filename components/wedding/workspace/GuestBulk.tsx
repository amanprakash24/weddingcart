'use client';

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { BULK_MAX, fromContacts, parsePasted, toRows, type BulkRow, type Skipped } from '@/lib/guest/bulk';

// Adding many guests and changing many at once (7 Dec 2026, "PR A"). Made for everyone: two big choices, a preview to check before
// anything is saved, and the side / family / functions set once for the whole batch. Used by the couple's My Wedding and the team's
// wedding workspace (the caller passes the API base).

type EventOption = { id: string; label: string };
type Side = 'BRIDE' | 'GROOM' | 'BOTH';
type GuestLite = { id: string; name: string; phone: string | null };
type Result<G> = { result: { added?: number; skipped?: number; updated?: number }; guests: G[] };

const btn = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-full px-5 text-[15px] font-semibold outline-none focus-visible:ring-2 focus-visible:ring-[#D9466F] focus-visible:ring-offset-2 disabled:opacity-50';
const primary = `${btn} bg-gradient-to-b from-[#E8607F] to-[#C23A60] text-white`;
const ghost = `${btn} bg-white text-[#5E3A35] ring-1 ring-inset ring-[#EBCFC7]`;
const label = 'text-xs font-bold uppercase tracking-[0.12em] text-[#8A6B66]';
const SIDES: { v: Side | ''; w: string }[] = [{ v: '', w: 'Not set' }, { v: 'BRIDE', w: 'Bride side' }, { v: 'GROOM', w: 'Groom side' }, { v: 'BOTH', w: 'Both' }];

// The phone's contact list (Chrome on Android). Not on iPhones or computers — those use "Paste a list".
type ContactsApi = { select: (props: string[], opts: { multiple: boolean }) => Promise<{ name?: string[]; tel?: string[] }[]> };
const contactsApi = (): ContactsApi | null => (typeof navigator !== 'undefined' && 'contacts' in navigator && typeof window !== 'undefined' && 'ContactsManager' in window ? (navigator as unknown as { contacts: ContactsApi }).contacts : null);

function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = prev; };
  }, [onClose]);
  // Rendered at page level, so a glass effect around the guest list can never trap it.
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center" style={{ backgroundColor: 'rgba(15,23,42,0.45)' }} onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title}
        className="flex max-h-[92vh] w-full flex-col rounded-t-[24px] bg-[#FFFBF9] text-[#3A2224] outline-none sm:max-w-[560px] sm:rounded-[24px]">
        <div className="flex items-center justify-between gap-3 border-b border-[#F1DAD3] px-5 py-3">
          <h2 className="text-lg font-bold text-[#6B2132]">{title}</h2>
          <button type="button" onClick={onClose} className={`${ghost} px-4`}>Close</button>
        </div>
        <div className="overflow-y-auto px-5 py-4">{children}</div>
      </div>
    </div>,
    document.body,
  );
}

/** Side, family group and functions, set once for many guests. `keep` adds "Keep as it is" choices (changing many). */
function SharedChoices({ events, groups, side, setSide, group, setGroup, fns, setFns, keep }: {
  events: EventOption[]; groups: string[];
  side: Side | '' | 'keep'; setSide: (s: Side | '' | 'keep') => void;
  group: string | null; setGroup: (g: string | null) => void;
  fns: Set<string> | null; setFns: (f: Set<string> | null) => void; keep: boolean;
}) {
  const sides = keep ? [{ v: 'keep' as const, w: 'Keep as it is' }, ...SIDES] : SIDES;
  return (
    <div className="flex flex-col gap-4">
      <fieldset>
        <legend className={label}>Side</legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {sides.map((o) => (
            <button key={o.v || 'none'} type="button" aria-pressed={side === o.v} onClick={() => setSide(o.v)}
              className={`min-h-11 rounded-full px-4 text-sm font-semibold ${side === o.v ? 'bg-[#FFE6EC] text-[#B3335A] ring-2 ring-[#E8607F]' : 'bg-white text-[#6E4F4A] ring-1 ring-[#EBCFC7]'}`}>{o.w}</button>
          ))}
        </div>
      </fieldset>
      <div>
        <label className={label} htmlFor="bulk-group">Family group</label>
        {keep && (
          <label className="mt-2 flex min-h-11 items-center gap-2 text-sm font-semibold">
            <input type="checkbox" checked={group === null} onChange={(e) => setGroup(e.target.checked ? null : '')} className="h-5 w-5 accent-[#D9466F]" /> Keep as it is
          </label>
        )}
        {group !== null && (
          <>
            <input id="bulk-group" list="bulk-groups" value={group} onChange={(e) => setGroup(e.target.value)} placeholder="e.g. Sharma family (optional)"
              className="mt-2 min-h-12 w-full rounded-xl border border-[#EBCFC7] bg-white px-3 text-base outline-none focus-visible:ring-2 focus-visible:ring-[#D9466F]" />
            <datalist id="bulk-groups">{groups.map((g) => <option key={g} value={g} />)}</datalist>
          </>
        )}
      </div>
      {events.length > 0 && (
        <fieldset>
          <legend className={label}>Invited to</legend>
          {keep && (
            <label className="mt-2 flex min-h-11 items-center gap-2 text-sm font-semibold">
              <input type="checkbox" checked={fns === null} onChange={(e) => setFns(e.target.checked ? null : new Set(events.map((x) => x.id)))} className="h-5 w-5 accent-[#D9466F]" /> Keep as it is
            </label>
          )}
          {fns !== null && (
            <div className="mt-2 flex flex-col gap-1.5">
              {events.map((e) => (
                <label key={e.id} className="flex min-h-11 items-center gap-3 rounded-xl bg-white px-3 text-[15px] ring-1 ring-[#F1DAD3]">
                  <input type="checkbox" checked={fns.has(e.id)} onChange={() => { const n = new Set(fns); if (n.has(e.id)) n.delete(e.id); else n.add(e.id); setFns(n); }} className="h-5 w-5 accent-[#D9466F]" />
                  {e.label}
                </label>
              ))}
              {fns.size === 0 && <p className="text-sm text-[#A3203F]">Tick at least one function.</p>}
            </div>
          )}
        </fieldset>
      )}
    </div>
  );
}

export function BulkAddSheet<G extends GuestLite>({ base, events, existing, groups, onDone, onClose }: {
  base: string; events: EventOption[]; existing: G[]; groups: string[]; onDone: (guests: G[], words: string) => void; onClose: () => void;
}) {
  const picker = useMemo(() => contactsApi(), []);
  const [step, setStep] = useState<'choose' | 'paste' | 'check'>('choose');
  const [text, setText] = useState('');
  const [rows, setRows] = useState<BulkRow[]>([]);
  const [skipped, setSkipped] = useState<Skipped[]>([]);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [side, setSide] = useState<Side | '' | 'keep'>('');
  const [group, setGroup] = useState<string | null>('');
  const [fns, setFns] = useState<Set<string> | null>(new Set(events.map((e) => e.id)));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const existingLite = useMemo(() => existing.map((g) => ({ name: g.name, phone: g.phone })), [existing]);

  const show = (r: BulkRow[], s: Skipped[]) => {
    setRows(r);
    setSkipped(s);
    setChosen(new Set(r.filter((x) => !x.duplicate).map((x) => x.key)));
    setStep('check');
    setError(r.length ? '' : 'No guests found in that list.');
  };
  async function pickContacts() {
    if (!picker) return;
    setError('');
    try {
      const picked = await picker.select(['name', 'tel'], { multiple: true });
      if (picked.length) show(toRows(fromContacts(picked), existingLite), []);
    } catch {
      setError('Could not open your contacts. You can paste a list instead.');
    }
  }
  const check = () => { const p = parsePasted(text, existingLite); show(p.rows, p.skipped); };

  const count = rows.filter((r) => chosen.has(r.key)).length;
  const tooMany = count > BULK_MAX;
  async function add() {
    setBusy(true);
    setError('');
    try {
      const allFns = !fns || fns.size === events.length;
      const res = await fetch(`${base}/bulk`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          guests: rows.filter((r) => chosen.has(r.key)).map((r) => ({ name: r.name, phone: r.phone })),
          side: side === '' || side === 'keep' ? null : side,
          familyGroup: group?.trim() || null,
          ...(allFns ? {} : { functionIds: [...(fns ?? [])] }),
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) throw new Error(json?.error || 'Could not add these guests. Please try again.');
      const { result, guests } = json.data as Result<G>;
      onDone(guests, `Added ${result.added} ${result.added === 1 ? 'guest' : 'guests'}${result.skipped ? ` · ${result.skipped} already on your list` : ''}.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not add these guests. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet title="Add many guests" onClose={onClose}>
      {step === 'choose' && (
        <div className="flex flex-col gap-3">
          {picker ? (
            <button type="button" onClick={pickContacts} className="flex min-h-16 flex-col items-start justify-center rounded-2xl bg-white px-4 py-3 text-left ring-1 ring-[#EBCFC7]">
              <span className="text-[17px] font-bold text-[#6B2132]">📇 Pick from phone contacts</span>
              <span className="text-sm text-[#6E4F4A]">Tick many people at once. Names and numbers come in by themselves.</span>
            </button>
          ) : (
            <p className="rounded-2xl bg-white px-4 py-3 text-sm text-[#6E4F4A] ring-1 ring-[#F1DAD3]">Picking from phone contacts works in Chrome on Android phones. Here, paste a list instead.</p>
          )}
          <button type="button" onClick={() => setStep('paste')} className="flex min-h-16 flex-col items-start justify-center rounded-2xl bg-white px-4 py-3 text-left ring-1 ring-[#EBCFC7]">
            <span className="text-[17px] font-bold text-[#6B2132]">📋 Paste a list</span>
            <span className="text-sm text-[#6E4F4A]">From Excel, a note on your phone, or a WhatsApp message — one guest per line.</span>
          </button>
          {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        </div>
      )}

      {step === 'paste' && (
        <div className="flex flex-col gap-3">
          <label className={label} htmlFor="bulk-paste">One guest per line — name and mobile</label>
          <textarea id="bulk-paste" value={text} onChange={(e) => setText(e.target.value)} rows={9} autoFocus
            placeholder={'Ramesh Sharma 98765 43210\nAsha Verma, +91 98765 43211\nMama ji'}
            className="w-full rounded-xl border border-[#EBCFC7] bg-white p-3 text-base outline-none focus-visible:ring-2 focus-visible:ring-[#D9466F]" />
          <p className="text-sm text-[#8A6B66]">A number is not needed — you can add it later. You will see the list before anything is saved.</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={check} disabled={!text.trim()} className={primary}>Check the list</button>
            <button type="button" onClick={() => setStep('choose')} className={ghost}>Back</button>
          </div>
        </div>
      )}

      {step === 'check' && (
        <div className="flex flex-col gap-4">
          <div>
            <p className="text-[15px] font-semibold">{count} of {rows.length} will be added</p>
            <ul className="mt-2 max-h-[34vh] divide-y divide-[#F1DAD3] overflow-y-auto rounded-xl bg-white ring-1 ring-[#F1DAD3]">
              {rows.map((r) => (
                <li key={r.key}>
                  <label className="flex min-h-12 items-center gap-3 px-3 py-2">
                    <input type="checkbox" checked={chosen.has(r.key)} onChange={() => { const n = new Set(chosen); if (n.has(r.key)) n.delete(r.key); else n.add(r.key); setChosen(n); }} className="h-5 w-5 shrink-0 accent-[#D9466F]" />
                    <span className="min-w-0 flex-1">
                      <span className="block break-words font-semibold">{r.name}</span>
                      <span className="block text-sm text-[#8A6B66]">{r.phone || 'No number'}{r.duplicate === 'list' ? ' · already on your list' : r.duplicate === 'batch' ? ' · twice in this list' : ''}</span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
            {skipped.length > 0 && (
              <details className="mt-2 text-sm text-[#8A6B66]">
                <summary className="min-h-11 cursor-pointer py-2 font-semibold">{skipped.length} {skipped.length === 1 ? 'line' : 'lines'} could not be read</summary>
                <ul className="list-disc pl-5">{skipped.map((s, i) => <li key={i} className="break-words">{s.line} — {s.reason}</li>)}</ul>
              </details>
            )}
          </div>
          <SharedChoices events={events} groups={groups} side={side} setSide={setSide} group={group} setGroup={setGroup} fns={fns} setFns={setFns} keep={false} />
          {tooMany && <p className="text-sm text-[#A3203F]">At most {BULK_MAX} at a time — untick some, and add the rest next.</p>}
          {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
          <div className="sticky bottom-0 -mx-5 flex flex-wrap gap-2 border-t border-[#F1DAD3] bg-[#FFFBF9] px-5 py-3">
            <button type="button" onClick={add} disabled={busy || count === 0 || tooMany || (fns !== null && fns.size === 0)} className={`${primary} flex-1`}>
              {busy ? 'Adding…' : `Add ${count} ${count === 1 ? 'guest' : 'guests'}`}
            </button>
            <button type="button" onClick={() => setStep('choose')} className={ghost}>Start again</button>
          </div>
        </div>
      )}
    </Sheet>
  );
}

export function BulkEditSheet<G extends GuestLite>({ base, events, groups, guestIds, onDone, onClose }: {
  base: string; events: EventOption[]; groups: string[]; guestIds: string[]; onDone: (guests: G[], words: string) => void; onClose: () => void;
}) {
  const [side, setSide] = useState<Side | '' | 'keep'>('keep');
  const [group, setGroup] = useState<string | null>(null);
  const [fns, setFns] = useState<Set<string> | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const nothing = side === 'keep' && group === null && fns === null;

  async function apply() {
    setBusy(true);
    setError('');
    try {
      const res = await fetch(`${base}/bulk`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          guestIds,
          ...(side === 'keep' ? {} : { side: side || null }),
          ...(group === null ? {} : { familyGroup: group.trim() || null }),
          ...(fns === null ? {} : { functionIds: [...fns] }),
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) throw new Error(json?.error || 'Could not change these guests. Please try again.');
      const { result, guests } = json.data as Result<G>;
      onDone(guests, `Changed ${result.updated} ${result.updated === 1 ? 'guest' : 'guests'}.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not change these guests. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet title={`Change ${guestIds.length} ${guestIds.length === 1 ? 'guest' : 'guests'}`} onClose={onClose}>
      <p className="mb-4 text-[15px] text-[#6E4F4A]">Only what you change here is changed. Answers already given are kept.</p>
      <SharedChoices events={events} groups={groups} side={side} setSide={setSide} group={group} setGroup={setGroup} fns={fns} setFns={setFns} keep />
      {error && <p role="alert" className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      <div className="sticky bottom-0 -mx-5 mt-4 flex flex-wrap gap-2 border-t border-[#F1DAD3] bg-[#FFFBF9] px-5 py-3">
        <button type="button" onClick={apply} disabled={busy || nothing || (fns !== null && fns.size === 0)} className={`${primary} flex-1`}>{busy ? 'Saving…' : 'Save changes'}</button>
        <button type="button" onClick={onClose} className={ghost}>Cancel</button>
      </div>
    </Sheet>
  );
}
