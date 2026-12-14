'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ImagePlus, Paintbrush, X } from 'lucide-react';
import { BANNER_MAX_EDGE, BANNER_THEMES, bannerLook, type BannerTheme } from '@/lib/customer/banner';
import { fitForUpload } from '@/lib/images/fitForUpload';
import { osFontClasses } from '@/app/fonts/osFonts';

// My Wedding banner background (7 Dec 2026, founder: "give here access to change the background"). The layers behind the banner's
// words — the couple's photo or a ready design — and, for the couple's own login only, a "Change background" button and panel.
// A photo always sits under a dark layer so the white names stay readable.

export type Banner = { theme: string | null; imageUrl: string | null };

export function BannerLayers({ banner }: { banner: Banner }) {
  const look = bannerLook(banner);
  if (look.imageUrl) {
    return (
      <>
        {/* eslint-disable-next-line @next/next/no-img-element -- the couple's own photo, already scaled down when stored */}
        <img src={look.imageUrl} alt="" aria-hidden className="pointer-events-none absolute inset-0 -z-20 h-full w-full object-cover" />
        <div aria-hidden className="absolute inset-0 -z-10 bg-[linear-gradient(0deg,rgba(15,23,42,0.88)_0%,rgba(15,23,42,0.55)_50%,rgba(15,23,42,0.25)_100%)]" />
      </>
    );
  }
  return (
    <>
      <div aria-hidden className="absolute inset-0 -z-30" style={{ background: look.background }} />
      {/* eslint-disable-next-line @next/next/no-img-element -- decorative brand mark behind the glass */}
      <img src="/images/vivah-os/mark-large.png" alt="" aria-hidden className="pointer-events-none absolute -right-6 top-4 -z-20 h-[62%] w-auto max-w-none opacity-50 sm:-right-4 sm:-top-20 sm:h-[160%] sm:opacity-60" />
      {look.theme === 'night' && <div aria-hidden className="absolute -left-24 bottom-[-40%] -z-20 h-80 w-80 rounded-full bg-[var(--primary)] opacity-35 blur-3xl" />}
      <div aria-hidden className="absolute inset-0 -z-10 bg-[linear-gradient(100deg,rgba(15,23,42,0.85)_0%,rgba(15,23,42,0.55)_55%,rgba(15,23,42,0.35)_100%)]" />
    </>
  );
}

export function ChangeBackground({ weddingId, banner, onChange }: { weddingId: string; banner: Banner; onChange: (b: Banner) => void }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const look = bannerLook(banner);
  const url = `/api/customer/weddings/${weddingId}/banner`;

  useEffect(() => {
    if (!open) return;
    panel.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  function close() {
    setOpen(false);
    setError(null);
    opener.current?.focus();
  }

  async function send(what: string, init: RequestInit) {
    setBusy(what);
    setError(null);
    try {
      const res = await fetch(url, init);
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) throw new Error(json?.error || 'That did not save — please try again');
      onChange(json.data as Banner);
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : 'That did not save — please try again');
      return false;
    } finally {
      setBusy(null);
    }
  }

  const pickTheme = (theme: BannerTheme) => send(theme, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ theme }) });
  const removePhoto = () => send('remove', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ removePhoto: true }) });
  async function upload(f: File | undefined) {
    if (!f) return;
    const body = new FormData();
    body.append('photo', await fitForUpload(f, BANNER_MAX_EDGE));
    const ok = await send('photo', { method: 'POST', body });
    if (file.current) file.current.value = '';
    if (ok) close();
  }

  return (
    <>
      {/* Round icon on phones so it never covers the labels; the words from tablet width up */}
      <button ref={opener} type="button" onClick={() => setOpen(true)} aria-haspopup="dialog" title="Change background"
        className="absolute right-3 top-3 z-10 inline-flex h-11 min-w-11 items-center justify-center gap-1.5 rounded-full border border-white/40 bg-black/30 text-sm font-bold text-white backdrop-blur hover:bg-black/45 sm:right-5 sm:top-5 sm:px-3.5">
        <Paintbrush className="h-4 w-4" aria-hidden /><span className="sr-only sm:not-sr-only">Change background</span>
      </button>

      {/* Rendered at page level: the banner's glass effect would otherwise trap a fixed panel inside the banner box. os-theme gives the
          page's colours and fonts there; its own page background is overridden inline so the page stays visible behind the dim. */}
      {open && createPortal(
        <div className={`os-theme ${osFontClasses} fixed inset-0 z-50 flex items-end justify-center sm:items-center`} style={{ backgroundColor: 'rgba(15,23,42,0.45)' }} onClick={(e) => e.target === e.currentTarget && close()}>
          <div ref={panel} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="bg-title"
            className="max-h-[88vh] w-full overflow-y-auto rounded-t-[24px] bg-white p-5 text-[var(--color-text-primary)] outline-none sm:max-w-[460px] sm:rounded-[24px] sm:p-6">
            <div className="flex items-center justify-between gap-3">
              <h2 id="bg-title" className="text-lg font-bold">Change background</h2>
              <button type="button" onClick={close} aria-label="Close" className="flex h-11 w-11 items-center justify-center rounded-full hover:bg-black/5"><X className="h-5 w-5" aria-hidden /></button>
            </div>
            <p className="mt-1 text-sm text-[var(--color-text-secondary)]">Only you two can change this. Your family sees what you choose.</p>

            <h3 className="mt-4 text-xs font-bold uppercase tracking-[0.14em] text-[var(--color-text-muted)]">Your own photo</h3>
            <div className="mt-2 flex flex-wrap gap-2">
              <button type="button" disabled={!!busy} onClick={() => file.current?.click()}
                className="inline-flex min-h-11 items-center gap-2 rounded-full bg-[var(--primary)] px-4 text-sm font-bold text-white disabled:opacity-50">
                <ImagePlus className="h-4 w-4" aria-hidden />{busy === 'photo' ? 'Uploading…' : look.imageUrl ? 'Upload a different photo' : 'Upload a photo'}
              </button>
              {look.imageUrl && (
                <button type="button" disabled={!!busy} onClick={removePhoto}
                  className="inline-flex min-h-11 items-center rounded-full border border-[var(--color-border,#E5E7EB)] px-4 text-sm font-bold disabled:opacity-50">
                  {busy === 'remove' ? 'Removing…' : 'Remove photo'}
                </button>
              )}
              <input ref={file} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => upload(e.target.files?.[0])} />
            </div>
            <p className="mt-1.5 text-xs text-[var(--color-text-muted)]">A JPG, PNG or WebP photo — a pre-wedding shoot works well. Large photos are made smaller for you.</p>

            <h3 className="mt-5 text-xs font-bold uppercase tracking-[0.14em] text-[var(--color-text-muted)]">Or a ready design</h3>
            <div role="radiogroup" aria-label="Ready designs" className="mt-2 grid grid-cols-3 gap-2">
              {(Object.keys(BANNER_THEMES) as BannerTheme[]).map((t) => {
                const on = !look.imageUrl && look.theme === t;
                return (
                  <button key={t} type="button" role="radio" aria-checked={on} disabled={!!busy} onClick={() => pickTheme(t)}
                    className={`relative flex min-h-[64px] items-end rounded-xl p-2 text-left text-xs font-bold text-white disabled:opacity-60 ${on ? 'ring-2 ring-[var(--primary)] ring-offset-2' : ''}`}
                    style={{ background: BANNER_THEMES[t].background }}>
                    {on && <Check className="absolute right-1.5 top-1.5 h-4 w-4" aria-hidden />}
                    {busy === t ? 'Saving…' : BANNER_THEMES[t].label}
                  </button>
                );
              })}
            </div>

            {error && <p role="alert" className="mt-3 rounded-xl bg-[#FEF2F2] px-3 py-2 text-sm font-semibold text-[#991B1B]">{error}</p>}
            <button type="button" onClick={close} className="mt-5 min-h-11 w-full rounded-full border border-[var(--color-border,#E5E7EB)] text-sm font-bold">Done</button>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
