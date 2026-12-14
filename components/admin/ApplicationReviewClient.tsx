'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, CheckCircle2, AlertCircle, Eye } from 'lucide-react';
import ApplicationActions, { whatsAppLink } from '@/components/admin/ApplicationActions';
import ApplicationCategories from '@/components/admin/ApplicationCategories';
import ApplicationMedia from '@/components/admin/ApplicationMedia';
import ApplicationPreview from '@/components/admin/ApplicationPreview';
import VendorLoginCode from '@/components/admin/VendorLoginCode';
import { STATUS_LABEL, statusFromWire } from '@/lib/vendorApplication/status';
import type { ReviewSection } from '@/lib/vendorApplication/review';
import type { MediaWire } from '@/lib/vendorApplication/mediaWire';

// One registration on its own page (vendor registration plan, PR 7): each section marked Complete / Missing / Check, the public
// preview, a suggested Request-info message that opens WhatsApp with the vendor's own link, the actions and the history. The
// photo, category and action panels are the same ones the list card uses, so the rules cannot differ.

type Review = {
  application: {
    id: string; status: string; businessName: string; ownerName: string; ownerPhone: string; ownerEmail: string; city: string; address: string; mapLink: string; areaSuggestion?: string; areaRef?: { name: string; status: string } | null; experience: string;
    description: string; instagram: string; website: string; capabilities: string[]; categoryId: string; additionalCategoryIds: string[];
    categoryBlocks: unknown; media: MediaWire[]; vendorId: string | null; listingPath: string | null; createdAt: string; kind: string;
  };
  update: { lines: string[]; stale: boolean; currentVersion: number | null; baseVersion: number | null } | null;
  categories: { id: string; slug: string; name: string }[];
  sections: ReviewSection[];
  ready: boolean;
  suggestedMessage: string;
  resume: { path: string; expiresAt: string; expired: boolean } | null;
};

const MARK = {
  COMPLETE: { label: 'Complete', tone: 'bg-emerald-50 text-emerald-700 border-emerald-200', Icon: CheckCircle2 },
  MISSING: { label: 'Missing', tone: 'bg-red-50 text-red-700 border-red-200', Icon: AlertCircle },
  CHECK: { label: 'Check', tone: 'bg-amber-50 text-amber-800 border-amber-200', Icon: Eye },
} as const;

export default function ApplicationReviewClient({ id }: { id: string }) {
  const [data, setData] = useState<Review | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isFounder, setIsFounder] = useState(false);
  const [firstCode, setFirstCode] = useState<string | undefined>();
  const [existingLogin, setExistingLogin] = useState(false);
  const [seenNewer, setSeenNewer] = useState(false);

  const [version, setVersion] = useState(0);
  const load = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    let live = true;
    fetch(`/api/vendor-applications/${id}/review`, { cache: 'no-store' })
      .then(async (res) => ({ status: res.status, body: await res.json().catch(() => ({})) }))
      .then(({ status, body }) => {
        if (!live) return;
        if (body.success) {
          setData(body.data);
          setError(null);
        } else setError(status === 401 ? 'Please sign in to the admin.' : status === 404 ? 'This application was not found.' : body.error ?? 'Could not load the application.');
      })
      .catch(() => live && setError('Could not reach the server. Please try again.'));
    return () => { live = false; };
  }, [id, version]);

  useEffect(() => {
    fetch('/api/admin/me').then((r) => r.json()).then((d) => setIsFounder(d.role === 'super_admin')).catch(() => {});
  }, []);

  if (error) return <main className="mx-auto max-w-5xl p-4"><p role="alert" className="text-sm text-red-600">{error}</p></main>;
  if (!data) return <main className="mx-auto max-w-5xl p-4"><p className="text-sm text-gray-500">Loading…</p></main>;
  const a = data.application;
  const status = statusFromWire(a.status) ?? 'NEW';

  return (
    <main className="mx-auto max-w-6xl px-3 py-4 sm:px-6">
      <Link href="/admin?tab=outside-vendors" className="inline-flex min-h-9 items-center gap-1 text-xs font-semibold text-indigo-700"><ArrowLeft className="h-3.5 w-3.5" aria-hidden /> All applications</Link>
      <header className="mt-2 flex flex-wrap items-center gap-2">
        <h1 className="text-xl font-bold text-gray-900">{a.businessName}</h1>
        <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-semibold text-gray-700">{STATUS_LABEL[status]}</span>
        {data.ready && status !== 'APPROVED' && <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">Nothing missing</span>}
        {a.listingPath && <Link href={a.listingPath} target="_blank" className="text-xs font-semibold text-amber-700 underline">Live listing</Link>}
      </header>
      <p className="text-xs text-gray-500">{data.update ? 'Sent' : 'Registered'} {new Date(a.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })} · {a.city}</p>

      <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
        <div className="space-y-4">
          {data.update && (
            <section className="rounded-2xl border border-violet-200 bg-violet-50 p-4 text-sm text-violet-950">
              <h2 className="font-semibold">Update to an existing listing</h2>
              {['APPROVED', 'REJECTED', 'ARCHIVED'].includes(String(a.status).toUpperCase()) ? (
                <p className="mt-0.5 text-xs">{String(a.status).toUpperCase() === 'APPROVED' ? `Approved — the listing is now version ${data.update.currentVersion ?? '—'}. Its versions are on the listing's Vendors form.` : 'Not applied — the live listing did not change.'}</p>
              ) : (<>
              <p className="mt-0.5 text-xs">Couples keep seeing the live listing (version {data.update.currentVersion ?? '—'}) until you approve this. Only what changes:</p>
              {a.description && <p className="mt-2 rounded-lg bg-white/70 p-2 text-xs">Note from the vendor: {a.description}</p>}
              <ul className="mt-2 list-disc space-y-0.5 pl-5 text-xs">{data.update.lines.length ? data.update.lines.map((l) => <li key={l}>{l}</li>) : <li>Nothing differs from the live listing any more.</li>}</ul>
              {data.update.stale && (
                <label className="mt-3 flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900">
                  <input type="checkbox" checked={seenNewer} onChange={(e) => setSeenNewer(e.target.checked)} className="mt-0.5 h-4 w-4" />
                  <span>This was sent against version {data.update.baseVersion ?? '—'}; the listing is now version {data.update.currentVersion}. The changes above are shown against the current version — tick to confirm you checked them before approving.</span>
                </label>
              )}
              </>)}
            </section>
          )}

          {data.sections.length > 0 && <section aria-label="What to check" className="grid gap-2 sm:grid-cols-2">
            {data.sections.map((s) => {
              const m = MARK[s.mark];
              return (
                <div key={s.key} className={`rounded-xl border p-3 ${m.tone}`}>
                  <p className="flex items-center gap-1.5 text-sm font-semibold"><m.Icon className="h-4 w-4" aria-hidden /> {s.title}: {m.label}</p>
                  {s.missing.length > 0 && <ul className="mt-1 list-disc pl-5 text-xs">{s.missing.map((x) => <li key={x}>Missing: {x}</li>)}</ul>}
                  {s.check.length > 0 && <ul className="mt-1 list-disc pl-5 text-xs">{s.check.map((x) => <li key={x}>{x}</li>)}</ul>}
                  {s.notes.length > 0 && <ul className="mt-1 pl-1 text-[11px] text-gray-600">{s.notes.map((x) => <li key={x}>{x}</li>)}</ul>}
                </div>
              );
            })}
          </section>}

          {!data.update && <section className="rounded-2xl border border-gray-200 bg-white p-4 text-xs text-gray-700">
            <h2 className="mb-2 text-sm font-semibold text-gray-900">Business details</h2>
            <dl className="grid gap-x-4 gap-y-1 sm:grid-cols-2">
              <div><dt className="inline font-semibold">Owner: </dt><dd className="inline">{a.ownerName}</dd></div>
              <div><dt className="inline font-semibold">Mobile: </dt><dd className="inline">{a.ownerPhone}</dd></div>
              {a.ownerEmail && <div><dt className="inline font-semibold">Email: </dt><dd className="inline">{a.ownerEmail}</dd></div>}
              <div className="sm:col-span-2"><dt className="inline font-semibold">Address: </dt><dd className="inline">{a.address || <span className="text-amber-700">Not given</span>}</dd></div>
              <div className="sm:col-span-2"><dt className="inline font-semibold">Area: </dt><dd className="inline">{a.areaRef ? a.areaRef.name : a.areaSuggestion ? <>{a.areaSuggestion} <span className="text-amber-700">(typed, not in the list: on approval it is matched to an area with that name or spelling, or added to Areas for the team to check)</span></> : <span className="text-amber-700">Not given</span>}</dd></div>
              {a.mapLink && <div className="sm:col-span-2"><dt className="inline font-semibold">Google Maps: </dt><dd className="inline"><a href={a.mapLink} target="_blank" rel="noopener noreferrer nofollow" className="break-all text-blue-700 underline">Open the vendor&apos;s map link</a></dd></div>}
              {a.experience && <div><dt className="inline font-semibold">Experience: </dt><dd className="inline">{a.experience}</dd></div>}
              {a.instagram && <div><dt className="inline font-semibold">Instagram: </dt><dd className="inline">{a.instagram}</dd></div>}
              {a.website && <div><dt className="inline font-semibold">Website: </dt><dd className="inline break-all">{a.website}</dd></div>}
              {a.capabilities.length > 0 && <div className="sm:col-span-2"><dt className="inline font-semibold">Functions: </dt><dd className="inline">{a.capabilities.map((c) => c.toLowerCase().replace(/_/g, ' ')).join(', ')}</dd></div>}
            </dl>
            {a.description && <p className="mt-2 whitespace-pre-line text-gray-600">{a.description}</p>}
            <div className="mt-3 border-t border-gray-100 pt-2">
              <ApplicationCategories id={a.id} status={a.status} categoryId={a.categoryId} additionalCategoryIds={a.additionalCategoryIds} categoryBlocks={a.categoryBlocks} onChanged={load} />
            </div>
          </section>}

          {!data.update && <section className="rounded-2xl border border-gray-200 bg-white p-4">
            <h2 className="mb-1 text-sm font-semibold text-gray-900">Photos and video</h2>
            <ApplicationMedia id={a.id} status={a.status} media={a.media} onChanged={load} />
          </section>}

          {data.resume && (
            <section className={`rounded-2xl border p-4 text-xs ${data.resume.expired ? 'border-red-200 bg-red-50 text-red-800' : 'border-sky-200 bg-sky-50 text-sky-900'}`}>
              <h2 className="text-sm font-semibold">The vendor’s link</h2>
              {data.resume.expired ? (
                <p className="mt-1">The link expired on {new Date(data.resume.expiresAt).toLocaleDateString('en-IN')}. Use Request info again to send a new one.</p>
              ) : (
                <>
                  <p className="mt-1">Works until {new Date(data.resume.expiresAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}, and stops once the vendor sends their changes.</p>
                  <p className="mt-1 break-all font-mono text-[11px]">{typeof window !== 'undefined' ? window.location.origin : ''}{data.resume.path}</p>
                  <a href={whatsAppLink(a.ownerPhone, `Add the details for ${a.businessName} here: ${typeof window !== 'undefined' ? window.location.origin : ''}${data.resume.path}`)} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex min-h-9 items-center rounded-full bg-emerald-600 px-3 text-xs font-semibold text-white">Send the link again on WhatsApp</a>
                </>
              )}
            </section>
          )}

          <section className="rounded-2xl border border-gray-200 bg-white p-4">
            <h2 className="mb-1 text-sm font-semibold text-gray-900">Decision</h2>
            {status === 'APPROVED' && a.vendorId && <VendorLoginCode key={firstCode ?? 'none'} vendorId={a.vendorId} mobile={a.ownerPhone} firstCode={firstCode} existingLogin={existingLogin} />}
            <ApplicationActions
              id={a.id}
              status={a.status}
              isFounder={isFounder}
              suggestedMessage={data.suggestedMessage}
              ownerPhone={a.ownerPhone}
              acceptNewer={seenNewer}
              isUpdate={!!data.update}
              historyVersion={a.media.map((m) => m.status + (m.isCover ? '*' : '')).join() + '|' + a.categoryId + a.additionalCategoryIds.join()}
              onChanged={async (body) => {
                if (body.loginCode) setFirstCode(body.loginCode);
                if (body.existingLogin) setExistingLogin(true);
                load();
              }}
            />
          </section>
        </div>

        {!data.update && (
          <aside aria-label="Public preview" className="lg:sticky lg:top-4 lg:self-start">
            <ApplicationPreview app={a} categories={data.categories} />
          </aside>
        )}
      </div>
    </main>
  );
}
