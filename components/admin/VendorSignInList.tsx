'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, Copy, KeyRound, RefreshCw, Search } from 'lucide-react';
import { afterAccess, afterNewCode, LAST_SIGN_IN_DAYS, signInState, type VendorSignInRow, type VendorSignInState } from '@/lib/admin/vendorSignIns';

// code null: they were given access but kept a code of their own (nothing to show).
type FreshCode = { code: string | null; mobile: string };

// The founder's sign-in list on the Vendors page (7 Dec 2026). One row per vendor: the mobile that signs in for it, whether it has
// a code, when and by whom that was set, and its last sign-in. It never shows a code — none is stored, only a one-way hash. "New
// code" makes one for that vendor and shows it once (the same founder-only POST as the Edit panel); the vendor's old code stops
// working and they are signed out everywhere, so it asks first.

const STATE_LABEL: Record<VendorSignInState, string> = {
  NO_LOGIN: 'No login',
  NO_CODE: 'No code',
  NEVER_SIGNED_IN: `Not signed in (${LAST_SIGN_IN_DAYS} days)`,
  SIGNED_IN: 'Signed in',
};
const STATE_STYLE: Record<VendorSignInState, string> = {
  NO_LOGIN: 'bg-gray-100 text-gray-600',
  NO_CODE: 'bg-rose-50 text-rose-700',
  NEVER_SIGNED_IN: 'bg-amber-50 text-amber-800',
  SIGNED_IN: 'bg-emerald-50 text-emerald-700',
};
const STATES = Object.keys(STATE_LABEL) as VendorSignInState[];

const day = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }) : null;

function whoSetIt(login: NonNullable<VendorSignInRow['login']>): string {
  const c = login.lastChange;
  if (!c) return login.codeGiven ? 'Given by Shaadi Shopping (who: not recorded)' : 'Not recorded';
  if (c.themselves) return `Chosen by the vendor · ${day(c.at)}`;
  return `${c.kind === 'REPLACED' ? 'New code' : 'Given'} by ${c.by} · ${day(c.at)}`;
}

export default function VendorSignInList() {
  const [rows, setRows] = useState<VendorSignInRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<VendorSignInState | 'ALL'>('ALL');
  // Codes made on this visit, by vendor. Kept here, not in the row, so a code stays on screen even when its row no longer matches
  // the filter or the list is refreshed — it can never be shown again once it is gone.
  const [fresh, setFresh] = useState<Record<string, FreshCode>>({});

  const issued = useCallback((vendorId: string, code: FreshCode) => {
    setFresh((f) => ({ ...f, [vendorId]: code }));
    setRows((rs) => rs?.map((r) => (r.vendorId !== vendorId ? r : r.login ? afterNewCode(r, new Date()) : afterAccess(r, code.mobile, code.code !== null, new Date()))) ?? rs);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/admin/vendor-sign-ins', { cache: 'no-store' });
      const body = await res.json().catch(() => ({}));
      if (res.ok && body.success) setRows(body.data);
      else setError(body.error ?? 'Could not load the sign-in list. Please try again.');
    } catch {
      setError('Could not reach the server. Please try again.');
    }
    setLoading(false);
  }, []);

  // Deferred like the other admin panels (react-hooks/set-state-in-effect).
  useEffect(() => {
    const t = setTimeout(load, 0);
    return () => clearTimeout(t);
  }, [load]);

  const counts = useMemo(() => {
    const c: Record<VendorSignInState, number> = { NO_LOGIN: 0, NO_CODE: 0, NEVER_SIGNED_IN: 0, SIGNED_IN: 0 };
    for (const r of rows ?? []) c[signInState(r)] += 1;
    return c;
  }, [rows]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    const digits = q.replace(/\D/g, '');
    return (rows ?? []).filter(
      (r) =>
        fresh[r.vendorId] ||
        (filter === 'ALL' || signInState(r) === filter) &&
        (!q || r.name.toLowerCase().includes(q) || r.city.toLowerCase().includes(q) || (digits.length >= 3 && !!r.login?.mobile?.includes(digits)))
    );
  }, [rows, query, filter, fresh]);

  return (
    <div className="mb-5 rounded-2xl border border-gray-200 bg-white p-4 shadow-sm sm:p-5">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="flex items-center gap-2 text-base font-bold text-gray-900">
            <KeyRound className="h-4 w-4" aria-hidden /> Vendor sign-ins
          </h3>
          <p className="mt-1 max-w-2xl text-xs text-gray-500">
            Codes are never stored, only a scrambled copy, so they cannot be shown. A new code is shown once, here, when you make it — and
            the vendor&apos;s old code stops working. Founder only.
          </p>
        </div>
        <button type="button" onClick={load} disabled={loading} className="inline-flex items-center gap-1.5 rounded-full border border-gray-300 px-3 py-1.5 text-xs font-medium text-gray-700 hover:border-gray-400 disabled:opacity-50">
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden /> Refresh
        </button>
      </div>

      <div className="mb-3 flex flex-wrap gap-2" role="group" aria-label="Show">
        <FilterChip active={filter === 'ALL'} onClick={() => setFilter('ALL')} label={`All ${rows?.length ?? ''}`} />
        {STATES.map((s) => (
          <FilterChip key={s} active={filter === s} onClick={() => setFilter(s)} label={`${STATE_LABEL[s]} ${counts[s]}`} />
        ))}
      </div>

      <div className="relative mb-3 sm:w-80">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" aria-hidden />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search name, city or mobile"
          aria-label="Search vendor sign-ins"
          className="w-full rounded-xl border border-gray-200 py-2 pl-9 pr-3 text-sm focus:outline-none focus:ring-2 focus:ring-amber-300"
        />
      </div>

      {error && <p role="alert" className="mb-3 text-sm text-red-600">{error}</p>}
      {!rows && !error && <p className="text-sm text-gray-500">Loading…</p>}
      {rows && shown.length === 0 && <p className="text-sm text-gray-500">No vendor matches.</p>}

      {rows && shown.length > 0 && (
        <div className="divide-y divide-gray-100 rounded-xl border border-gray-100">
          <div className="hidden bg-gray-50 px-3 py-2 text-[11px] font-semibold uppercase tracking-wide text-gray-500 lg:grid lg:grid-cols-[1.6fr_1fr_1.6fr_1fr_1.3fr] lg:gap-3">
            <span>Vendor</span>
            <span>Sign-in mobile</span>
            <span>Code</span>
            <span>Last sign-in</span>
            <span>Action</span>
          </div>
          {shown.map((r) => (
            <SignInRow key={r.vendorId} row={r} fresh={fresh[r.vendorId] ?? null} onIssued={issued} />
          ))}
        </div>
      )}
    </div>
  );
}

function FilterChip({ active, onClick, label }: { active: boolean; onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`rounded-full border px-3 py-1 text-xs font-medium ${active ? 'border-gray-900 bg-gray-900 text-white' : 'border-gray-200 text-gray-600 hover:border-gray-400'}`}
    >
      {label}
    </button>
  );
}

type RowProps = { row: VendorSignInRow; fresh: FreshCode | null; onIssued: (vendorId: string, code: FreshCode) => void };

function SignInRow({ row, fresh, onIssued }: RowProps) {
  const state = signInState(row);
  const login = row.login;
  return (
    <div className="grid gap-2 px-3 py-3 text-sm lg:grid-cols-[1.6fr_1fr_1.6fr_1fr_1.3fr] lg:items-start lg:gap-3">
      <div className="min-w-0">
        <p className="font-semibold text-gray-900">{row.name}</p>
        <p className="text-xs text-gray-500">
          {row.category} · {row.city}
          {!row.listed && <span className="ml-1 rounded bg-gray-100 px-1.5 py-0.5 text-[10px] text-gray-600">not listed</span>}
        </p>
        {row.teamCount > 0 && <p className="mt-0.5 text-xs text-gray-500">+ {row.teamCount} team {row.teamCount === 1 ? 'person' : 'people'}, each with their own code</p>}
      </div>
      <div className="text-gray-700">
        <span className="text-xs text-gray-400 lg:hidden">Mobile: </span>
        {login?.mobile ?? <span className="text-gray-400">—</span>}
      </div>
      <div className="text-xs text-gray-600">
        <span className={`mr-1.5 inline-block rounded-full px-2 py-0.5 text-[11px] font-medium ${STATE_STYLE[state]}`}>{STATE_LABEL[state]}</span>
        {login?.hasCode && (
          <span className="mt-1 block">
            Set {day(login.codeSetAt) ?? '(date not recorded)'} — {whoSetIt(login)}
          </span>
        )}
      </div>
      <div className="text-xs text-gray-600">
        <span className="text-gray-400 lg:hidden">Last sign-in: </span>
        {!login ? <span className="text-gray-400">—</span> : login.lastSignInAt ? day(login.lastSignInAt) : <span className="text-gray-400">Not in the last {LAST_SIGN_IN_DAYS} days</span>}
      </div>
      <div className="text-xs">
        <RowAction row={row} fresh={fresh} onIssued={onIssued} />
      </div>
    </div>
  );
}

function RowAction({ row, fresh: code, onIssued }: RowProps) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const login = row.login;

  // No login (a vendor added by the team, not by its own registration): the founder gives it one — "Give Vivah OS access".
  if (!login && !code) return <GiveAccess row={row} onIssued={onIssued} />;
  if (login?.onTeam) return <span className="text-gray-500">Also on the Shaadi Shopping team — only they can change this code, from My sign-in.</span>;

  async function make() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/vendors/${row.vendorId}/login-code`, { method: 'POST' });
      const body = await res.json().catch(() => ({}));
      if (res.ok && body.success) {
        setAsking(false);
        onIssued(row.vendorId, { code: body.loginCode, mobile: body.mobile ?? login?.mobile ?? '' });
      } else {
        setError(body.error ?? 'Could not make a new code. Please try again.');
      }
    } catch {
      setError('Could not reach the server. Please try again.');
    }
    setBusy(false);
  }

  async function copy() {
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code.code ?? '');
      setCopied(true);
    } catch {
      setError('Could not copy — please select the code and copy it yourself.');
    }
  }

  if (code && code.code === null) {
    return (
      <p className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-2.5 text-gray-700">
        Vivah OS is ready. This mobile already had its own code, so nothing new was made — they sign in at /vendor/login with {code.mobile} and the code they already use.
      </p>
    );
  }

  if (code) {
    return (
      <div className="space-y-1.5 rounded-xl border border-amber-200 bg-amber-50/60 p-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="select-all rounded-lg bg-white px-2.5 py-1 font-mono text-base font-bold tracking-[0.25em] text-gray-900 ring-1 ring-amber-200">{code.code}</span>
          <button type="button" onClick={copy} className="inline-flex items-center gap-1 rounded-full border border-gray-300 bg-white px-2.5 py-1 font-medium text-gray-700">
            {copied ? <Check className="h-3 w-3" aria-hidden /> : <Copy className="h-3 w-3" aria-hidden />} {copied ? 'Copied' : 'Copy'}
          </button>
        </div>
        <p className="text-gray-700">Signs in at /vendor/login with {code.mobile}.</p>
        <p className="font-medium text-amber-800">Shown only now — it cannot be shown again, only replaced.</p>
      </div>
    );
  }

  if (asking) {
    return (
      <div className="space-y-1.5 rounded-xl border border-gray-200 bg-gray-50 p-2.5">
        <p className="text-gray-700">
          {login?.hasCode ? 'Their current code stops working and they are signed out on every device.' : 'They get their first code.'} Make a new code?
        </p>
        <div className="flex gap-2">
          <button type="button" disabled={busy} onClick={make} className="rounded-full bg-gray-900 px-3 py-1 font-medium text-white disabled:opacity-50">
            {busy ? 'Making…' : 'Make a new code'}
          </button>
          <button type="button" disabled={busy} onClick={() => setAsking(false)} className="rounded-full border border-gray-300 bg-white px-3 py-1 font-medium text-gray-700 disabled:opacity-50">
            Cancel
          </button>
        </div>
        {error && <p role="alert" className="text-red-600">{error}</p>}
      </div>
    );
  }

  return (
    <div>
      <button type="button" onClick={() => setAsking(true)} className="inline-flex items-center gap-1.5 rounded-full border border-gray-300 px-3 py-1 font-medium text-gray-700 hover:border-gray-500">
        <KeyRound className="h-3.5 w-3.5" aria-hidden /> {login?.hasCode ? 'New code' : 'Make first code'}
      </button>
      {error && <p role="alert" className="mt-1 text-red-600">{error}</p>}
    </div>
  );
}

// "Give Vivah OS access" (7 Dec 2026): the owner's mobile → their login, their first code (shown once) and their Vivah OS business.
function GiveAccess({ row, onIssued }: Pick<RowProps, 'row' | 'onIssued'>) {
  const [open, setOpen] = useState(false);
  const [mobile, setMobile] = useState(row.ownerMobile ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function give() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/vendors/${row.vendorId}/access`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mobile }) });
      const body = await res.json().catch(() => ({}));
      if (res.ok && body.success) onIssued(row.vendorId, { code: body.data.code, mobile: body.data.mobile });
      else setError(body.error ?? 'Could not give access. Please try again.');
    } catch {
      setError('Could not reach the server. Please try again.');
    }
    setBusy(false);
  }

  if (!open) {
    return (
      <div className="space-y-1">
        <p className="text-gray-500">No login yet.</p>
        <button type="button" onClick={() => setOpen(true)} className="inline-flex items-center gap-1.5 rounded-full bg-gray-900 px-3 py-1 font-medium text-white">
          <KeyRound className="h-3.5 w-3.5" aria-hidden /> Give Vivah OS access
        </button>
      </div>
    );
  }

  return (
    <form
      className="space-y-1.5 rounded-xl border border-gray-200 bg-gray-50 p-2.5"
      onSubmit={(e) => {
        e.preventDefault();
        void give();
      }}
    >
      <label className="block text-gray-700">
        Owner&apos;s mobile
        <input
          type="tel"
          inputMode="numeric"
          autoComplete="off"
          value={mobile}
          onChange={(e) => setMobile(e.target.value)}
          placeholder="10-digit mobile"
          className="mt-1 block w-full rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-sm text-gray-900"
        />
      </label>
      <p className="text-gray-500">They sign in with this mobile and a code shown once here. Their Vivah OS opens with their bookings.</p>
      <div className="flex gap-2">
        <button type="submit" disabled={busy} className="rounded-full bg-gray-900 px-3 py-1 font-medium text-white disabled:opacity-50">
          {busy ? 'Giving access…' : 'Give access'}
        </button>
        <button type="button" disabled={busy} onClick={() => setOpen(false)} className="rounded-full border border-gray-300 bg-white px-3 py-1 font-medium text-gray-700 disabled:opacity-50">
          Cancel
        </button>
      </div>
      {error && <p role="alert" className="text-red-600">{error}</p>}
    </form>
  );
}
