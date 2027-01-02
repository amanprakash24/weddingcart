'use client';

import { useState } from 'react';
import { Check, ImageIcon, Star, X } from 'lucide-react';
import type { MediaWire } from '@/lib/vendorApplication/mediaWire';
import { approvalBlocker, canReviewMedia, mediaName, RECOMMENDED_PHOTOS, type MediaItem } from '@/lib/vendorApplication/media';
import { REASON_LIMITS, statusFromWire } from '@/lib/vendorApplication/status';
import type { ApplicationMediaKind, MediaReviewStatus } from '@/generated/prisma/enums';

// The photos, menu cards and video of one registration, each approved or rejected on its own (vendor registration plan, PR 2,
// 8 Dec 2026). Rules: lib/vendorApplication/media.ts — the same ones the API enforces. A rejected photo stays here for the team;
// only approved photos (cover first) and an approved video reach the listing. No browser pop-ups: a reason is typed under the photo.

const toItem = (m: MediaWire): MediaItem => ({
  id: m.id,
  kind: m.kind.toUpperCase() as ApplicationMediaKind,
  url: m.url,
  position: m.position,
  status: m.status.toUpperCase() as MediaReviewStatus,
  isCover: m.isCover,
});

const BADGE: Record<string, { label: string; tone: string }> = {
  pending: { label: 'Waiting', tone: 'bg-amber-100 text-amber-800' },
  approved: { label: 'Approved', tone: 'bg-emerald-100 text-emerald-800' },
  rejected: { label: 'Rejected', tone: 'bg-red-100 text-red-700' },
};

export interface ApplicationMediaProps {
  id: string;
  status: string; // the application's, as the API sends it
  media: MediaWire[];
  onChanged: () => void | Promise<void>;
}

export default function ApplicationMedia({ id, status, media, onChanged }: ApplicationMediaProps) {
  const appStatus = statusFromWire(status) ?? 'NEW';
  const reviewable = canReviewMedia(appStatus);
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const items = media.map(toItem);
  // Photos in upload order, then the video.
  const shown = [...media.filter((m) => m.kind === 'photo'), ...media.filter((m) => m.kind === 'video')];
  const menus = media.filter((m) => m.kind === 'menu');
  const waiting = shown.filter((m) => m.status === 'pending').length;
  const approvedPhotos = media.filter((m) => m.kind === 'photo' && m.status === 'approved').length;
  const blocker = reviewable ? approvalBlocker(items) : null;

  async function act(body: Record<string, string>, key: string) {
    setBusy(key);
    setError(null);
    try {
      const res = await fetch(`/api/vendor-applications/${id}/media`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const answer = await res.json().catch(() => ({}));
      if (!res.ok || !answer.success) return setError(answer.error ?? 'Could not save. Please try again.');
      setRejecting(null);
      setReason('');
      await onChanged();
    } catch {
      setError('Could not reach the server. Please try again.');
    } finally {
      setBusy(null);
    }
  }

  if (media.length === 0) return <p className="mt-3 text-xs text-gray-400">No photos were uploaded with this registration.</p>;

  return (
    <div className="mt-3">
      {reviewable && shown.length > 0 && (
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <p className="text-xs font-semibold text-gray-700">
            Photos{shown.some((m) => m.kind === 'video') ? ' and video' : ''}: {waiting ? `${waiting} waiting` : 'all decided'}
            {' · '}
            {approvedPhotos} approved
          </p>
          {waiting > 0 && (
            <button type="button" disabled={!!busy} onClick={() => act({ action: 'approve_all' }, 'all')} className="inline-flex min-h-9 items-center gap-1 rounded-full border border-emerald-300 bg-white px-3 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-50 disabled:opacity-50">
              <Check className="h-3.5 w-3.5" aria-hidden /> {busy === 'all' ? 'Saving…' : `Approve all waiting (${waiting})`}
            </button>
          )}
        </div>
      )}
      {reviewable && blocker && <p className="mb-2 text-xs text-amber-700">Before Approve &amp; List: {blocker}</p>}
      {reviewable && !blocker && approvedPhotos < RECOMMENDED_PHOTOS && (
        <p className="mb-2 text-xs text-amber-700">Only {approvedPhotos} approved photo{approvedPhotos === 1 ? '' : 's'}; {RECOMMENDED_PHOTOS} or more make a better listing.</p>
      )}

      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
        {shown.map((m) => {
          const item = toItem(m);
          const name = mediaName(item, items);
          const badge = BADGE[m.status] ?? BADGE.pending;
          return (
            <li key={m.id} className={`overflow-hidden rounded-xl border ${m.status === 'rejected' ? 'border-red-200 bg-red-50/40' : 'border-gray-200 bg-white'}`}>
              <div className="relative">
                {m.kind === 'video' ? (
                  <video src={m.url} controls preload="metadata" className="h-28 w-full bg-black object-contain" aria-label={name} />
                ) : (
                  <a href={m.url} target="_blank" rel="noopener noreferrer" className="block h-28 w-full" aria-label={`Open ${name}`}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img loading="lazy" decoding="async" src={m.url} alt={name} className={`h-full w-full object-cover ${m.status === 'rejected' ? 'opacity-50' : ''}`} />
                  </a>
                )}
                {m.isCover && (
                  <span className="absolute left-1.5 top-1.5 inline-flex items-center gap-0.5 rounded-full bg-indigo-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                    <Star className="h-2.5 w-2.5" aria-hidden /> Cover
                  </span>
                )}
              </div>
              <div className="space-y-1.5 p-2">
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[11px] font-semibold text-gray-700">{name}</span>
                  <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${badge.tone}`}>{badge.label}</span>
                </div>
                {m.status === 'rejected' && m.reason && <p className="text-[11px] text-red-700">Reason: {m.reason}</p>}
                {m.reviewedByName && <p className="text-[10px] text-gray-400">by {m.reviewedByName}</p>}
                {reviewable && (
                  <div className="flex flex-wrap gap-1">
                    {m.status !== 'approved' && (
                      <button type="button" disabled={!!busy} onClick={() => act({ action: 'approve', mediaId: m.id }, m.id)} className="min-h-8 rounded-full border border-emerald-300 px-2.5 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-50 disabled:opacity-50">
                        {busy === m.id ? 'Saving…' : 'Approve'}
                      </button>
                    )}
                    {m.status !== 'rejected' && (
                      <button type="button" disabled={!!busy} aria-expanded={rejecting === m.id} onClick={() => { setError(null); setReason(''); setRejecting(rejecting === m.id ? null : m.id); }} className="min-h-8 rounded-full border border-red-200 px-2.5 text-[11px] font-semibold text-red-600 hover:bg-red-50 disabled:opacity-50">
                        Reject
                      </button>
                    )}
                    {m.kind === 'photo' && m.status === 'approved' && !m.isCover && (
                      <button type="button" disabled={!!busy} onClick={() => act({ action: 'cover', mediaId: m.id }, m.id + 'c')} className="min-h-8 rounded-full border border-indigo-200 px-2.5 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-50 disabled:opacity-50">
                        {busy === m.id + 'c' ? 'Saving…' : 'Set as cover'}
                      </button>
                    )}
                  </div>
                )}
                {rejecting === m.id && (
                  <div className="space-y-1">
                    <label htmlFor={`media-${m.id}-reason`} className="block text-[11px] font-semibold text-gray-700">Why reject it? (needed)</label>
                    <textarea id={`media-${m.id}-reason`} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={REASON_LIMITS.max} rows={2} placeholder="e.g. Not this venue" className="w-full rounded-lg border border-gray-300 px-2 py-1 text-xs focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100" />
                    <div className="flex gap-1">
                      <button type="button" disabled={!!busy} onClick={() => act({ action: 'reject', mediaId: m.id, reason }, m.id)} className="min-h-8 rounded-full bg-gray-900 px-3 text-[11px] font-semibold text-white disabled:opacity-50">
                        {busy === m.id ? 'Saving…' : 'Reject'}
                      </button>
                      <button type="button" onClick={() => setRejecting(null)} className="min-h-8 rounded-full px-2 text-[11px] text-gray-600">
                        <X className="inline h-3 w-3" aria-hidden /> Cancel
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ul>

      {menus.length > 0 && (
        <div className="mt-3">
          <p className="mb-1 flex items-center gap-1 text-[11px] font-semibold text-gray-600">
            <ImageIcon className="h-3 w-3" aria-hidden /> Menu cards: for the team, not shown on the listing
          </p>
          <div className="flex flex-wrap gap-2">
            {menus.map((m) => (
              <a key={m.id} href={m.url} target="_blank" rel="noopener noreferrer" className="block h-16 w-16 overflow-hidden rounded-lg border border-gray-200" aria-label={`Open ${mediaName(toItem(m), items)}`}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img loading="lazy" decoding="async" src={m.url} alt={mediaName(toItem(m), items)} className="h-full w-full object-cover" />
              </a>
            ))}
          </div>
        </div>
      )}

      {error && <p role="alert" className="mt-2 text-xs font-medium text-red-600">{error}</p>}
    </div>
  );
}
