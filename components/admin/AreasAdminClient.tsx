'use client';

import { useCallback, useEffect, useState } from 'react';
import AreaPicker, { areaPayload, NO_AREA, type AreaValue } from '@/components/AreaPicker';

// The team's Areas screen (10 Dec 2026): one list of localities per city, so the same place is always the same area.
// - Waiting for a check: names vendors typed. Approve one, or say it is the same as an area already in the list.
// - Areas: rename, other spellings, join duplicates ("Same as"), remove an unused one.
// - Listings with no area: pick each one's area.
// - Joined: every "Same as" can be undone.
// No browser pop-ups: every step that moves listings asks for a second click on the same row.

type Listing = { id: string; name: string; status: string; isVenue: boolean };
type Area = {
  id: string;
  name: string;
  slug: string;
  aliases: string[];
  status: 'ACTIVE' | 'SUGGESTED' | 'MERGED';
  hasOwnPage: boolean;
  mergedInto: string | null;
  mergedCount: number;
  listings: Listing[];
  publishedVenues: number;
};
type NoArea = { id: string; name: string; oldArea: string; address: string; status: string; isVenue: boolean };
type Data = { city: string; cities: string[]; areas: Area[]; noArea: NoArea[] };

const btn = 'min-h-9 rounded-lg border border-gray-300 bg-white px-3 text-xs font-semibold text-gray-800 hover:bg-gray-50 disabled:opacity-50';
const btnDark = 'min-h-9 rounded-lg bg-gray-900 px-3 text-xs font-semibold text-white hover:bg-gray-800 disabled:opacity-50';
const input = 'w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-rose-200';
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

async function call(url: string, method: string, body?: unknown) {
  const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.success) throw new Error(json?.error || 'That did not work. Please try again.');
  return json.data;
}

export default function AreasAdminClient() {
  const [city, setCity] = useState('Patna');
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (c: string) => {
    setError(null);
    try {
      const res = await fetch(`/api/admin/areas?city=${encodeURIComponent(c)}`, { cache: 'no-store' });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) throw new Error(json?.error || 'Could not load the areas.');
      setData(json.data);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load the areas.');
    }
  }, []);
  useEffect(() => {
    const t = setTimeout(() => void load(city), 0);
    return () => clearTimeout(t);
  }, [city, load]);

  const run = async (fn: () => Promise<unknown>, done: string | ((d: unknown) => string)) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const d = await fn();
      setNotice(typeof done === 'string' ? done : done(d));
      await load(city);
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : 'That did not work.');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const areas = data?.areas ?? [];
  const waiting = areas.filter((a) => a.status === 'SUGGESTED');
  const active = areas.filter((a) => a.status === 'ACTIVE');
  const merged = areas.filter((a) => a.status === 'MERGED');

  return (
    <div className="mx-auto max-w-5xl space-y-5 p-4 sm:p-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-gray-900">Areas</h1>
          <p className="max-w-2xl text-sm text-gray-600">
            One list of localities per city. Vendors pick their area from it, so the same place is always the same area. Names they type that are
            not in the list wait here for you.
          </p>
        </div>
        <label className="text-sm font-medium text-gray-700">
          City{' '}
          <select value={city} onChange={(e) => setCity(e.target.value)} className="ml-1 min-h-9 rounded-lg border border-gray-300 bg-white px-2 text-sm">
            {[...new Set(['Patna', ...(data?.cities ?? [])])].map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </label>
      </header>

      {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{error}</p>}
      {notice && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
      {!data && !error && <p className="text-sm text-gray-500">Loading…</p>}

      {data && (
        <>
          <Section title={`Waiting for a check (${waiting.length})`} hint="Names vendors typed. Approve it as a new area, or say which area it is.">
            {waiting.length === 0 ? (
              <p className="text-sm text-gray-500">Nothing waiting.</p>
            ) : (
              waiting.map((a) => <AreaRow key={a.id} area={a} others={active} busy={busy} run={run} />)
            )}
          </Section>

          <Section title={`Areas in ${tidyCity(city)} (${active.length})`} hint="Approved areas: the list everyone picks from.">
            <AddArea city={city} busy={busy} run={run} />
            {active.map((a) => (
              <AreaRow key={a.id} area={a} others={active.filter((x) => x.id !== a.id)} busy={busy} run={run} />
            ))}
          </Section>

          <Section title={`Listings with no area (${data.noArea.length})`} hint="Pick each listing's area. The old typed area and the address are shown to help.">
            {data.noArea.length === 0 ? (
              <p className="text-sm text-gray-500">Every listing in this city has an area.</p>
            ) : (
              data.noArea.map((l) => <NoAreaRow key={l.id} listing={l} city={city} busy={busy} run={run} />)
            )}
          </Section>

          {merged.length > 0 && (
            <Section title={`Joined (${merged.length})`} hint="Areas joined into another with “Same as”. Undo brings the area and its listings back.">
              {merged.map((a) => (
                <div key={a.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-gray-200 bg-white p-3 text-sm">
                  <span>
                    <b>{a.name}</b> → {a.mergedInto ?? 'an area that was removed'} <span className="text-gray-500">({plural(a.mergedCount, 'listing')} moved)</span>
                  </span>
                  <button type="button" className={btn} disabled={busy} onClick={() => run(() => call(`/api/admin/areas/${a.id}/undo-merge`, 'POST'), `“${a.name}” is back.`)}>
                    Undo
                  </button>
                </div>
              ))}
            </Section>
          )}
        </>
      )}
    </div>
  );
}

const tidyCity = (c: string) => c.replace(/\b\w/g, (x) => x.toUpperCase());

function Section({ title, hint, children }: { title: string; hint: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2 rounded-2xl border border-gray-200 bg-gray-50/60 p-4">
      <div>
        <h2 className="text-base font-semibold text-gray-900">{title}</h2>
        <p className="text-xs text-gray-600">{hint}</p>
      </div>
      {children}
    </section>
  );
}

type Run = (fn: () => Promise<unknown>, done: string | ((d: unknown) => string)) => Promise<boolean>;

const splitNames = (s: string) => s.split(',').map((x) => x.trim()).filter(Boolean);

function AddArea({ city, busy, run }: { city: string; busy: boolean; run: Run }) {
  const [name, setName] = useState('');
  const [aliases, setAliases] = useState('');
  return (
    <form
      className="grid gap-2 rounded-xl border border-dashed border-gray-300 bg-white p-3 sm:grid-cols-[1fr_1fr_auto]"
      onSubmit={async (e) => {
        e.preventDefault();
        if (await run(() => call('/api/admin/areas', 'POST', { city, name, aliases: splitNames(aliases) }), `“${name.trim()}” added.`)) {
          setName('');
          setAliases('');
        }
      }}
    >
      <label className="text-xs font-medium text-gray-700">
        New area
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="e.g. Rukanpura" className={input} />
      </label>
      <label className="text-xs font-medium text-gray-700">
        Other spellings <span className="font-normal text-gray-500">(comma between)</span>
        <input value={aliases} onChange={(e) => setAliases(e.target.value)} placeholder="e.g. Rukunpura" className={input} />
      </label>
      <button type="submit" className={`${btnDark} self-end`} disabled={busy || name.trim().length < 2}>
        Add area
      </button>
    </form>
  );
}

function AreaRow({ area, others, busy, run }: { area: Area; others: Area[]; busy: boolean; run: Run }) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(area.name);
  const [aliases, setAliases] = useState(area.aliases.join(', '));
  const [into, setInto] = useState('');
  const [sure, setSure] = useState<'merge' | 'remove' | null>(null);
  const target = others.find((o) => o.id === into);
  const suggested = area.status === 'SUGGESTED';

  return (
    <div className={`space-y-2 rounded-xl border bg-white p-3 text-sm ${suggested ? 'border-amber-300' : 'border-gray-200'}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-semibold text-gray-900">
            {area.name}
            {area.hasOwnPage && <span className="ml-2 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-800 ring-1 ring-emerald-200">Has its own page</span>}
            {suggested && <span className="ml-2 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-900 ring-1 ring-amber-200">Typed by a vendor</span>}
          </p>
          {area.aliases.length > 0 && <p className="text-xs text-gray-500">Also written: {area.aliases.join(', ')}</p>}
          <p className="text-xs text-gray-600">
            {plural(area.listings.length, 'listing')}
            {area.listings.length > 0 && `: ${area.listings.slice(0, 4).map((l) => l.name + (l.status === 'PUBLISHED' ? '' : ' (not live)')).join(', ')}${area.listings.length > 4 ? ` +${area.listings.length - 4} more` : ''}`}
            {' · '}
            {plural(area.publishedVenues, 'live venue')}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {suggested && (
            <button type="button" className={btnDark} disabled={busy} onClick={() => run(() => call(`/api/admin/areas/${area.id}`, 'PATCH', { approve: true }), `“${area.name}” is now in the list.`)}>
              Approve
            </button>
          )}
          <button type="button" className={btn} disabled={busy} onClick={() => setEditing((x) => !x)}>
            {editing ? 'Close' : 'Edit'}
          </button>
          {!area.hasOwnPage && area.listings.length === 0 && (
            sure === 'remove' ? (
              <button type="button" className="min-h-9 rounded-lg bg-red-600 px-3 text-xs font-semibold text-white disabled:opacity-50" disabled={busy} onClick={() => run(() => call(`/api/admin/areas/${area.id}`, 'DELETE'), `“${area.name}” removed.`)}>
                Yes, remove
              </button>
            ) : (
              <button type="button" className={btn} disabled={busy} onClick={() => setSure('remove')}>
                Remove
              </button>
            )
          )}
        </div>
      </div>

      {editing && (
        <form
          className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await run(() => call(`/api/admin/areas/${area.id}`, 'PATCH', { ...(area.hasOwnPage ? {} : { name }), aliases: splitNames(aliases) }), 'Saved.')) setEditing(false);
          }}
        >
          <label className="text-xs font-medium text-gray-700">
            Name {area.hasOwnPage && <span className="font-normal text-gray-500">(fixed: its page finds venues by this name)</span>}
            <input value={name} onChange={(e) => setName(e.target.value)} disabled={area.hasOwnPage} maxLength={60} className={input} />
          </label>
          <label className="text-xs font-medium text-gray-700">
            Other spellings <span className="font-normal text-gray-500">(comma between)</span>
            <input value={aliases} onChange={(e) => setAliases(e.target.value)} className={input} />
          </label>
          <button type="submit" className={`${btnDark} self-end`} disabled={busy}>
            Save
          </button>
        </form>
      )}

      {!area.hasOwnPage && others.length > 0 && (
        <div className="flex flex-wrap items-end gap-2 border-t border-gray-100 pt-2">
          <label className="text-xs font-medium text-gray-700">
            Same as
            <select
              value={into}
              onChange={(e) => {
                setInto(e.target.value);
                setSure(null);
              }}
              className="ml-1 min-h-9 rounded-lg border border-gray-300 bg-white px-2 text-sm"
            >
              <option value="">Pick the area it really is…</option>
              {others.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
          </label>
          {target &&
            (sure === 'merge' ? (
              <button
                type="button"
                className={btnDark}
                disabled={busy}
                onClick={() =>
                  run(() => call(`/api/admin/areas/${area.id}/merge`, 'POST', { intoId: target.id }), (d) => {
                    const r = d as { moved: number; into: string };
                    return `Joined: ${plural(r.moved, 'listing')} moved to “${r.into}”; “${area.name}” is now one of its spellings. You can undo it below.`;
                  })
                }
              >
                Yes, move {plural(area.listings.length, 'listing')} to {target.name}
              </button>
            ) : (
              <button type="button" className={btn} disabled={busy} onClick={() => setSure('merge')}>
                Join into {target.name}
              </button>
            ))}
        </div>
      )}
    </div>
  );
}

function NoAreaRow({ listing, city, busy, run }: { listing: NoArea; city: string; busy: boolean; run: Run }) {
  const [value, setValue] = useState<AreaValue>(listing.oldArea ? { areaId: '', areaSuggestion: '', label: listing.oldArea } : NO_AREA);
  const chosen = areaPayload(value);
  return (
    <div className="grid gap-2 rounded-xl border border-gray-200 bg-white p-3 text-sm sm:grid-cols-[1fr_16rem_auto] sm:items-start">
      <div className="min-w-0">
        <p className="font-semibold text-gray-900">
          {listing.name} {listing.status !== 'PUBLISHED' && <span className="text-xs font-normal text-gray-500">(not live)</span>}
        </p>
        <p className="break-words text-xs text-gray-600">
          {listing.oldArea && <>Typed area: “{listing.oldArea}” · </>}
          {listing.address || 'No address'}
        </p>
      </div>
      <AreaPicker by="team" city={city} value={value} onChange={setValue} inputClassName={input} />
      <button
        type="button"
        className={btnDark}
        disabled={busy || (!chosen.areaId && !chosen.areaSuggestion)}
        onClick={() => run(() => call('/api/admin/areas/listing', 'POST', { vendorId: listing.id, ...chosen }), `${listing.name}: area saved.`)}
      >
        Save area
      </button>
    </div>
  );
}
