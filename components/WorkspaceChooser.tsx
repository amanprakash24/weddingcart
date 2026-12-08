'use client';

import { useEffect, useState } from 'react';
import Image from 'next/image';
import { signOut } from 'next-auth/react';
import { Building2, ChevronRight, Loader2, LogOut, ShieldCheck } from 'lucide-react';
import { VivahOsMark } from '@/components/vivah-os/VivahOsLogo';
import { PRODUCT_NAME, type Product } from '@/lib/productName';

// "Choose Workspace" (7 Oct 2026): where a person lands right after signing in. One person may be a member of several businesses
// — and of Shaadi Shopping's own team — so they pick the one they are working in now. With exactly one membership there is nothing
// to choose: it opens by itself. The server checks every choice against their memberships (POST /api/workspace); this screen only
// lists what the server said they belong to.
type Workspace = { businessId: string; name: string; kind: 'PLATFORM' | 'VENDOR'; product?: Product; role: string; jobTitle: string | null; home: string };

const ROLE_WORDS: Record<string, string> = { OWNER: 'Owner', MANAGER: 'Manager', EMPLOYEE: 'Employee', STAFF: 'Staff' };

export default function WorkspaceChooser() {
  const [list, setList] = useState<Workspace[] | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'signedOut' | 'none' | 'error'>('loading');
  const [opening, setOpening] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function open(w: Workspace) {
    if (opening) return;
    setOpening(w.businessId);
    setError(null);
    try {
      const res = await fetch('/api/workspace', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ businessId: w.businessId }) });
      const b = await res.json().catch(() => ({}));
      if (res.ok && b.success) {
        window.location.href = b.data.home;
        return;
      }
      setError(b.error ?? 'That workspace could not be opened. Please try again.');
    } catch {
      setError('Could not connect — please check your connection and try again.');
    }
    setOpening(null);
  }

  useEffect(() => {
    let live = true;
    fetch('/api/workspace')
      .then(async (r) => ({ status: r.status, body: await r.json().catch(() => ({})) }))
      .then(({ status, body }) => {
        if (!live) return;
        if (status === 401) return setState('signedOut');
        if (!body.success) return setState('error');
        const workspaces: Workspace[] = body.data.workspaces;
        setList(workspaces);
        if (workspaces.length === 0) return setState('none');
        // Exactly one: nothing to choose.
        if (workspaces.length === 1) return void open(workspaces[0]);
        setState('ready');
      })
      .catch(() => live && setState('error'));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once, when the screen opens
  }, []);

  const loading = (state === 'loading' || (list?.length === 1 && state !== 'error')) && !error;

  return (
    // Same maroon and gold as the team sign-in (VendorCodeLoginClient, `team`), so signing in and opening a workspace feel like one
    // step (8 Dec 2026, founder: the old screen looked too plain). Motion only where the person allows it (motion-safe).
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-[#1E0510] px-5 py-12">
      <Image src="/images/homepage-poster.jpg" alt="" fill priority sizes="100vw" className="object-cover" />
      <div aria-hidden className="absolute inset-0 bg-gradient-to-b from-[#2E0A16]/80 via-[#2E0A16]/85 to-[#1E0510]/95" />
      <div aria-hidden className="pointer-events-none absolute left-1/2 top-[18%] h-[420px] w-[420px] -translate-x-1/2 rounded-full bg-[#C5A46D]/15 blur-[110px]" />
      <div aria-hidden className="pointer-events-none absolute -bottom-32 -left-24 h-80 w-80 rounded-full bg-[#8B1A4A]/35 blur-[100px]" />
      <div aria-hidden className="pointer-events-none absolute -right-24 top-10 h-72 w-72 rounded-full bg-[#9E2A55]/25 blur-[100px]" />

      <div className="relative w-full max-w-md">
        <div className="flex flex-col items-center text-center">
          {/* The mark only (11 Nov 2026): someone choosing here may work in Vivah OS, Venue OS and Vendor OS — each card names its own. */}
          <div className="relative flex h-40 w-40 items-center justify-center">
            <div aria-hidden className="absolute inset-4 rounded-full bg-[#E8C98A]/10 blur-xl" />
            <svg aria-hidden viewBox="0 0 160 160" className={`absolute inset-0 h-full w-full ${loading ? 'motion-safe:animate-[spin-slow_5s_linear_infinite]' : ''}`}>
              <defs>
                <linearGradient id="ws-ring" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stopColor="#F3DEB0" />
                  <stop offset="55%" stopColor="#C5A46D" stopOpacity="0.5" />
                  <stop offset="100%" stopColor="#C5A46D" stopOpacity="0" />
                </linearGradient>
              </defs>
              <circle cx="80" cy="80" r="76" fill="none" stroke="#E8C98A" strokeOpacity="0.12" strokeWidth="1" />
              <circle cx="80" cy="80" r="76" fill="none" stroke="url(#ws-ring)" strokeWidth="1.5" strokeLinecap="round" strokeDasharray={loading ? '150 330' : '478 0'} />
            </svg>
            <div className="relative motion-safe:animate-float">
              <VivahOsMark size={92} tone="light" title="Shaadi Shopping" />
            </div>
          </div>

          <p className="mt-5 flex items-center gap-3 text-[11px] font-semibold uppercase tracking-[0.32em] text-[#E8C98A]">
            <span aria-hidden className="h-px w-8 bg-gradient-to-r from-transparent to-[#E8C98A]/80" />
            Vivah OS
            <span aria-hidden className="h-px w-8 bg-gradient-to-l from-transparent to-[#E8C98A]/80" />
          </p>
        </div>

        {loading && (
          <div role="status" aria-live="polite" className="mt-6 text-center motion-safe:animate-fade-in">
            <h1 className="font-playfair text-[2rem] leading-tight text-[#FFF7EA] sm:text-[2.25rem]">Welcome back</h1>
            <p className="mt-3 flex items-center justify-center gap-1 text-sm tracking-wide text-[#E9D9C3]/85">
              Opening your workspace
              <span aria-hidden className="ml-1 inline-flex gap-1">
                {[0, 150, 300].map((delay) => (
                  <span key={delay} className="h-1 w-1 rounded-full bg-[#E8C98A] motion-safe:animate-bounce" style={{ animationDelay: `${delay}ms` }} />
                ))}
              </span>
            </p>
            <div aria-hidden className="mx-auto mt-6 h-[3px] w-52 overflow-hidden rounded-full bg-white/10">
              <div className="h-full w-full rounded-full bg-[linear-gradient(90deg,transparent,#C5A46D,#F3DEB0,#C5A46D,transparent)] bg-[length:200%_100%] motion-safe:animate-[shimmer_1.8s_linear_infinite]" />
            </div>
            <p className="mt-10 text-[11px] uppercase tracking-[0.25em] text-[#E9D9C3]/40">Shaadi Shopping</p>
          </div>
        )}

        {!loading && (
          <div className="mt-6 rounded-[28px] border border-[#E8C98A]/30 bg-[#FFFAF5]/95 p-6 shadow-[0_30px_80px_-20px_rgba(0,0,0,0.6),0_0_0_1px_rgba(255,255,255,0.4)_inset] backdrop-blur-xl motion-safe:animate-fade-in sm:p-8">
            {state === 'ready' && list && (
              <>
                <h1 className="font-playfair text-[1.65rem] font-bold leading-tight text-[#2A1F1B]">Choose your workspace</h1>
                <p className="mt-1.5 text-sm leading-relaxed text-[#6B5B4D]">You are part of more than one business. Which one are you working in now?</p>
                <ul className="mt-6 space-y-3">
                  {list.map((w) => (
                    <li key={w.businessId}>
                      <button
                        type="button"
                        onClick={() => open(w)}
                        disabled={opening !== null}
                        className="group flex min-h-[72px] w-full items-center gap-3.5 rounded-2xl border border-[#E8DCC8] bg-white px-4 py-3 text-left shadow-[0_1px_2px_rgba(42,31,27,0.04)] transition duration-200 hover:-translate-y-0.5 hover:border-[#C5A46D] hover:shadow-[0_12px_28px_-12px_rgba(139,26,74,0.35)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C5A46D] disabled:translate-y-0 disabled:opacity-50 disabled:shadow-none"
                      >
                        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#8B1A4A] to-[#C5A46D] text-white shadow-[0_6px_16px_-6px_rgba(139,26,74,0.6)]">
                          {w.kind === 'PLATFORM' ? <ShieldCheck className="h-5 w-5" aria-hidden /> : <Building2 className="h-5 w-5" aria-hidden />}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-base font-semibold text-[#2A1F1B]">{w.name}</span>
                          <span className="mt-0.5 block truncate text-xs text-[#8A7764]">{[w.product ? PRODUCT_NAME[w.product] : null, ROLE_WORDS[w.role] ?? w.role, w.jobTitle].filter((word, i, all) => word && all.indexOf(word) === i).join(' · ')}</span>
                        </span>
                        {opening === w.businessId ? (
                          <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#8B1A4A]" aria-hidden />
                        ) : (
                          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#F6EEE2] text-[#B08D55] transition group-hover:bg-[#8B1A4A] group-hover:text-white">
                            <ChevronRight className="h-4 w-4" aria-hidden />
                          </span>
                        )}
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}

            {state === 'none' && (
              <>
                <h1 className="font-playfair text-[1.65rem] font-bold leading-tight text-[#2A1F1B]">No workspace yet</h1>
                <p className="mt-2 text-sm leading-relaxed text-[#6B5B4D]">You are signed in, but you have not been added to a business yet. Ask the owner of your business to add you to their team, or call Shaadi Shopping.</p>
              </>
            )}

            {state === 'signedOut' && (
              <>
                <h1 className="font-playfair text-[1.65rem] font-bold leading-tight text-[#2A1F1B]">Please sign in</h1>
                <a href="/vendor/login" className="mt-5 inline-flex min-h-[52px] w-full items-center justify-center rounded-full bg-gradient-to-r from-[#8B1A4A] via-[#9E2A55] to-[#C5A46D] px-6 text-base font-semibold text-white shadow-[0_12px_32px_rgba(139,26,74,0.25)]">Sign in</a>
              </>
            )}

            {state === 'error' && <p role="alert" className="text-sm text-rose-700">Your workspaces could not be loaded. Please refresh the page.</p>}
            {error && <p role="alert" className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</p>}

            {(state === 'ready' || state === 'none') && (
              <button type="button" onClick={() => signOut({ callbackUrl: '/vendor/login' })} className="mt-5 flex min-h-11 w-full items-center justify-center gap-1.5 border-t border-[#E8DCC8] pt-4 text-xs font-medium text-[#6B5B4D] hover:text-[#8B1A4A]">
                <LogOut className="h-3.5 w-3.5" aria-hidden /> Sign out
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
