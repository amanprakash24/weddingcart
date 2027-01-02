'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Bell, CalendarDays, Camera, Check, ChevronLeft, ChevronRight, ExternalLink, FileText, Film, ImagePlus, Pencil, RefreshCw, Send, Sparkles, ThumbsDown, Trash2, Undo2 } from 'lucide-react';
import { fromIndiaLocal, toIndiaLocal } from '@/lib/content/post';

// The content desk (26 Dec 2026), founder only: one queue for Instagram, Facebook and the blog
// (services/contentDesk.service.ts). The drafting agent writes the items; the founder adds a photo or video where one is
// needed, edits what they want, and approves the week. Nothing goes public before that.

type Channel = 'INSTAGRAM' | 'FACEBOOK' | 'BLOG';
type Status = 'DRAFT' | 'APPROVED' | 'PUBLISHING' | 'PUBLISHED' | 'FAILED' | 'CANCELLED' | 'REJECTED';
type Brand = 'SHAADI_SHOPPING' | 'VIVAH_OS';
interface Brief { objective?: string; audience?: string; hook?: string; pillar?: string; bestTimeIndia?: string; photoIdea?: string; reelScript?: string; palette?: string; layoutUsed?: string }
interface Item {
  id: string; channel: Channel; caption: string; imageUrls: string[]; videoUrl: string | null; status: Status;
  scheduledFor: string | null; note: string | null; createdBy: string; approvedAt: string | null; publishedAt: string | null;
  permalink: string | null; error: string | null; needsUpload: boolean;
  brand: Brand; brief: Brief | null; rejectReason: string | null; revisionOfId: string | null;
  blog: { id: string; slug: string; title: string; status: 'DRAFT' | 'PUBLISHED' } | null;
}
interface DeskData {
  instagram: { configured: boolean; account: { name: string; connectedAt: string; tokenExpiresAt: string | null } | null };
  facebook: { configured: boolean; account: { name: string; connectedAt: string } | null };
  blogDrafts: { id: string; title: string; slug: string }[];
  agent: { configured: boolean };
  items: Item[];
}

const CHANNEL: Record<Channel, { label: string; cls: string }> = {
  INSTAGRAM: { label: 'Instagram', cls: 'bg-pink-50 text-pink-700' },
  FACEBOOK: { label: 'Facebook', cls: 'bg-blue-50 text-blue-700' },
  BLOG: { label: 'Blog', cls: 'bg-emerald-50 text-emerald-700' },
};
const STATUS: Record<Status, { label: string; cls: string }> = {
  DRAFT: { label: 'Draft', cls: 'bg-gray-100 text-gray-700' },
  APPROVED: { label: 'Approved · will go out', cls: 'bg-indigo-50 text-indigo-700' },
  PUBLISHING: { label: 'Posting…', cls: 'bg-amber-50 text-amber-800' },
  PUBLISHED: { label: 'Published', cls: 'bg-emerald-50 text-emerald-700' },
  FAILED: { label: 'Did not go out', cls: 'bg-red-50 text-red-700' },
  CANCELLED: { label: 'Removed', cls: 'bg-gray-100 text-gray-500' },
  REJECTED: { label: 'Rejected', cls: 'bg-rose-50 text-rose-700' },
};
const BRAND: Record<Brand, { label: string; cls: string }> = {
  SHAADI_SHOPPING: { label: 'Shaadi Shopping', cls: 'bg-violet-50 text-violet-700' },
  VIVAH_OS: { label: 'Vivah OS', cls: 'bg-amber-50 text-amber-800' },
};
const AGENT = 'Content agent';

/** Why the agent wrote this post (its brief): shown folded, so the card stays short. */
function BriefBox({ brief }: { brief: Brief }) {
  const rows: [string, string | undefined][] = [
    ['Objective', brief.objective], ['Audience', brief.audience], ['Hook', brief.hook], ['Content type', brief.pillar],
    ['Best time', brief.bestTimeIndia ? `${brief.bestTimeIndia} India time` : undefined], ['Photo idea', brief.photoIdea],
  ];
  return (
    <details className="mt-2 rounded-lg bg-gray-50 p-2 text-xs text-gray-700">
      <summary className="cursor-pointer font-semibold text-gray-800">Why this post</summary>
      <dl className="mt-2 space-y-1">
        {rows.filter(([, v]) => v).map(([k, v]) => <div key={k}><dt className="inline font-semibold">{k}: </dt><dd className="inline">{v}</dd></div>)}
      </dl>
      {brief.reelScript && <><p className="mt-2 font-semibold">Reel idea you could film</p><p className="whitespace-pre-line">{brief.reelScript}</p></>}
    </details>
  );
}

const IST = 5.5 * 3600_000;
const dayKey = (iso: string) => new Date(new Date(iso).getTime() + IST).toISOString().slice(0, 10);
const timeLabel = (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });
const dayLabel = (key: string) => new Date(`${key}T00:00:00Z`).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'UTC' });
function mondayKey(d: Date): string {
  const india = new Date(d.getTime() + IST);
  const dow = (india.getUTCDay() + 6) % 7;
  return new Date(Date.UTC(india.getUTCFullYear(), india.getUTCMonth(), india.getUTCDate() - dow)).toISOString().slice(0, 10);
}
const addDays = (key: string, n: number) => new Date(Date.parse(`${key}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const thumb = (url: string) => url.replace('/image/upload/', '/image/upload/c_fill,w_160,h_200,f_auto,q_auto/');

async function call(url: string, method: string, body?: unknown) {
  const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success) throw new Error(data?.error || 'Could not save. Please try again.');
  return data.data;
}

/** One photo or video, straight from the browser to Cloudinary with a one-file signature from our server. */
async function uploadFile(file: File, kind: 'image' | 'video', onProgress?: (pct: number) => void): Promise<string> {
  const sig = await call('/api/admin/content/upload', 'POST', { kind });
  if (file.size > sig.maxBytes) throw new Error(`That file is too big (${Math.round(file.size / 1048576)} MB). The most is ${Math.round(sig.maxBytes / 1048576)} MB.`);
  const form = new FormData();
  for (const [k, v] of Object.entries(sig.params as Record<string, string | number>)) form.append(k, String(v));
  form.append('api_key', sig.apiKey);
  form.append('signature', sig.signature);
  form.append('file', file);
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `https://api.cloudinary.com/v1_1/${sig.cloudName}/${sig.resourceType}/upload`);
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress?.(Math.round((e.loaded / e.total) * 100)); };
    xhr.onload = () => {
      try {
        const r = JSON.parse(xhr.responseText);
        if (xhr.status < 300 && typeof r.secure_url === 'string') resolve(r.secure_url);
        else reject(new Error(r?.error?.message || 'The upload did not finish. Please try again.'));
      } catch { reject(new Error('The upload did not finish. Please try again.')); }
    };
    xhr.onerror = () => reject(new Error('The upload did not finish. Check the internet and try again.'));
    xhr.send(form);
  });
}

function UploadButtons({ onUploaded, disabled, allowVideo = true }: { onUploaded: (url: string, kind: 'image' | 'video') => Promise<void>; disabled?: boolean; allowVideo?: boolean }) {
  const [pct, setPct] = useState<number | null>(null);
  const [error, setError] = useState('');
  const pick = (kind: 'image' | 'video') => async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = [...(e.target.files ?? [])];
    e.target.value = '';
    if (files.length === 0) return;
    setError('');
    try {
      for (const f of files) {
        setPct(0);
        const url = await uploadFile(f, kind, setPct);
        await onUploaded(url, kind);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The upload did not finish.');
    } finally {
      setPct(null);
    }
  };
  const btn = 'inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 py-2 text-xs font-semibold text-gray-800 hover:bg-gray-50';
  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <label className={`${btn} ${disabled || pct !== null ? 'pointer-events-none opacity-50' : ''}`}>
          <ImagePlus className="h-4 w-4" aria-hidden /> Upload photos
          <input type="file" accept="image/*" multiple className="sr-only" onChange={pick('image')} />
        </label>
        {allowVideo && (
          <label className={`${btn} ${disabled || pct !== null ? 'pointer-events-none opacity-50' : ''}`}>
            <Film className="h-4 w-4" aria-hidden /> Upload video
            <input type="file" accept="video/mp4,video/quicktime,video/webm" className="sr-only" onChange={pick('video')} />
          </label>
        )}
        {pct !== null && <span className="text-xs text-gray-600">Uploading… {pct}%</span>}
      </div>
      {error && <p role="alert" className="mt-1 text-xs text-red-600">{error}</p>}
    </div>
  );
}

function Media({ item }: { item: Item }) {
  if (item.videoUrl) return <video src={item.videoUrl} className="h-40 w-[128px] rounded-lg bg-black object-cover" controls preload="metadata" />;
  if (item.imageUrls.length === 0) return null;
  return (
    <div className="flex gap-1.5 overflow-x-auto">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {item.imageUrls.map((u) => <img loading="lazy" decoding="async" key={u} src={thumb(u)} alt="" className="h-40 w-32 shrink-0 rounded-lg object-cover" />)}
    </div>
  );
}

function ItemCard({ item, onChange }: { item: Item; onChange: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(false);
  const [caption, setCaption] = useState(item.caption);
  const [when, setWhen] = useState(item.scheduledFor ? toIndiaLocal(new Date(item.scheduledFor)) : '');
  const [note, setNote] = useState(item.note ?? '');
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const open = item.status === 'DRAFT' || item.status === 'APPROVED' || item.status === 'FAILED';
  const byAgent = item.createdBy === AGENT && !!item.brief;

  const act = async (body: Record<string, unknown>, confirmText?: string) => {
    if (confirmText && !window.confirm(confirmText)) return;
    setBusy(true);
    setError('');
    try {
      const r = await call(`/api/admin/content/${item.id}`, 'PATCH', body);
      if (body.action === 'publish-now' && r?.waiting) setError('Instagram is still preparing the video. It goes out on the next run, within 15 minutes.');
      setEditing(false);
      setRejecting(false);
      onChange();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save.');
    } finally {
      setBusy(false);
    }
  };
  const saveEdit = () => {
    const at = when ? fromIndiaLocal(when) : null;
    if (when && !at) { setError('Pick a date and time.'); return; }
    return act({ action: 'edit', caption, note, scheduledFor: at ? at.toISOString() : null });
  };
  const addMedia = async (url: string, kind: 'image' | 'video') => {
    await call(`/api/admin/content/${item.id}`, 'PATCH', kind === 'video' ? { action: 'edit', videoUrl: url, imageUrls: [] } : { action: 'edit', imageUrls: [...item.imageUrls, url], videoUrl: null });
    onChange();
  };
  const removeMedia = () => act({ action: 'edit', imageUrls: [], videoUrl: null });

  const pill = 'inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold';
  return (
    <li className="rounded-xl border border-gray-200 bg-white p-4">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className={`${pill} ${CHANNEL[item.channel].cls}`}>{CHANNEL[item.channel].label}</span>
        <span className={`${pill} ${STATUS[item.status].cls}`}>{STATUS[item.status].label}</span>
        {item.channel !== 'BLOG' && <span className={`${pill} ${BRAND[item.brand ?? 'SHAADI_SHOPPING'].cls}`}>{BRAND[item.brand ?? 'SHAADI_SHOPPING'].label}</span>}
        {item.revisionOfId && <span className={`${pill} bg-sky-50 text-sky-700`}>New version</span>}
        {item.needsUpload && open && <span className={`${pill} bg-amber-100 text-amber-900`}>Needs your upload</span>}
        <span className="text-gray-500">{item.scheduledFor ? timeLabel(item.scheduledFor) : 'No time set'} · by {item.createdBy}</span>
      </div>

      {item.channel === 'BLOG' ? (
        <p className="mt-2 flex items-center gap-2 text-sm font-semibold text-gray-900"><FileText className="h-4 w-4 text-emerald-700" aria-hidden />{item.blog?.title ?? item.caption}</p>
      ) : editing ? (
        <textarea value={caption} onChange={(e) => setCaption(e.target.value)} rows={6} maxLength={2200} className="mt-2 w-full rounded-lg border border-gray-300 p-2 text-sm" aria-label="Caption" />
      ) : (
        <p className="mt-2 whitespace-pre-line text-sm text-gray-800">{item.caption}</p>
      )}

      {item.channel !== 'BLOG' && (
        <div className="mt-3 space-y-2">
          <Media item={item} />
          {open && (item.needsUpload ? (
            <div className="rounded-lg border-2 border-dashed border-amber-300 bg-amber-50/60 p-3">
              <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-amber-900"><Camera className="h-4 w-4" aria-hidden />Add the photo(s) or the video for this post</p>
              <UploadButtons onUploaded={addMedia} disabled={busy} />
            </div>
          ) : editing && (
            <div className="flex flex-wrap items-center gap-2">
              {!item.videoUrl && item.imageUrls.length < 10 && <UploadButtons onUploaded={addMedia} disabled={busy} allowVideo={false} />}
              <button type="button" onClick={removeMedia} disabled={busy} className="rounded-lg border border-gray-300 px-3 py-2 text-xs font-semibold text-gray-700">Remove photos/video</button>
            </div>
          ))}
        </div>
      )}

      {editing ? (
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          <label className="text-xs font-medium text-gray-700">Time (India)
            <input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} className="mt-1 block w-full rounded-lg border border-gray-300 p-2 text-sm" />
          </label>
          <label className="text-xs font-medium text-gray-700">Note for the team (never posted)
            <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} className="mt-1 block w-full rounded-lg border border-gray-300 p-2 text-sm" />
          </label>
        </div>
      ) : item.note ? <p className="mt-2 whitespace-pre-line text-xs text-gray-500">Note: {item.note}</p> : null}
      {item.brief && !editing && <BriefBox brief={item.brief} />}
      {item.status === 'REJECTED' && item.rejectReason && <p className="mt-2 text-xs text-rose-700">Your reason: {item.rejectReason}</p>}
      {rejecting && (
        <div className="mt-3 rounded-lg border border-rose-200 bg-rose-50/60 p-3">
          <label className="text-xs font-semibold text-rose-900" htmlFor={`why-${item.id}`}>What is wrong with it?</label>
          <textarea id={`why-${item.id}`} value={reason} onChange={(e) => setReason(e.target.value)} rows={2} maxLength={500} placeholder="e.g. too long, the colours are dull, say more about winter weddings" className="mt-1 w-full rounded-lg border border-rose-200 p-2 text-sm" />
          <div className="mt-2 flex gap-2">
            <button type="button" onClick={() => act({ action: 'reject', reason })} disabled={busy || reason.trim().length < 3} className="rounded-lg bg-rose-700 px-3 py-2 text-xs font-semibold text-white disabled:opacity-40">Reject</button>
            <button type="button" onClick={() => setRejecting(false)} className="rounded-lg border border-gray-300 px-3 py-2 text-xs font-semibold text-gray-700">Keep it</button>
          </div>
        </div>
      )}

      {item.error && <p className="mt-2 text-xs text-red-600">{item.error}</p>}
      {error && <p role="alert" className="mt-2 text-xs text-red-600">{error}</p>}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        {editing ? (
          <>
            <button type="button" onClick={saveEdit} disabled={busy} className="rounded-lg bg-gray-900 px-3 py-2 text-xs font-semibold text-white disabled:opacity-40">Save</button>
            <button type="button" onClick={() => { setEditing(false); setCaption(item.caption); }} className="rounded-lg border border-gray-300 px-3 py-2 text-xs font-semibold text-gray-700">Cancel</button>
          </>
        ) : (
          <>
            {(item.status === 'DRAFT' || item.status === 'FAILED') && (
              <button type="button" onClick={() => act({ action: 'approve' })} disabled={busy || item.needsUpload} className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-3 py-2 text-xs font-semibold text-white disabled:opacity-40"><Check className="h-4 w-4" aria-hidden />Approve</button>
            )}
            {item.status === 'APPROVED' && (
              <>
                <button type="button" onClick={() => act({ action: 'publish-now' }, `Publish this ${CHANNEL[item.channel].label} item now? It cannot be taken back from here.`)} disabled={busy} className="inline-flex items-center gap-1 rounded-lg bg-gray-900 px-3 py-2 text-xs font-semibold text-white disabled:opacity-40"><Send className="h-4 w-4" aria-hidden />Post now</button>
                <button type="button" onClick={() => act({ action: 'unapprove' })} disabled={busy} className="inline-flex items-center gap-1 rounded-lg border border-gray-300 px-3 py-2 text-xs font-semibold text-gray-700"><Undo2 className="h-4 w-4" aria-hidden />Back to draft</button>
              </>
            )}
            {open && !rejecting && <button type="button" onClick={() => setRejecting(true)} disabled={busy} className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-3 py-2 text-xs font-semibold text-rose-700"><ThumbsDown className="h-4 w-4" aria-hidden />Reject</button>}
            {item.status === 'REJECTED' && byAgent && <button type="button" onClick={() => act({ action: 'revise' })} disabled={busy} className="inline-flex items-center gap-1 rounded-lg bg-violet-700 px-3 py-2 text-xs font-semibold text-white disabled:opacity-40"><RefreshCw className={`h-4 w-4 ${busy ? 'animate-spin' : ''}`} aria-hidden />{busy ? 'Writing a new version… (about a minute)' : 'Write a new version'}</button>}
            {open && <button type="button" onClick={() => setEditing(true)} disabled={busy} className="inline-flex items-center gap-1 rounded-lg border border-gray-300 px-3 py-2 text-xs font-semibold text-gray-700"><Pencil className="h-4 w-4" aria-hidden />Edit</button>}
            {item.channel === 'BLOG' && item.blog && open && <Link href={`/admin/blogs/${item.blog.id}`} className="inline-flex items-center gap-1 rounded-lg border border-gray-300 px-3 py-2 text-xs font-semibold text-gray-700"><FileText className="h-4 w-4" aria-hidden />Edit article</Link>}
            {open && <button type="button" onClick={() => act({ action: 'cancel' }, 'Remove this item from the desk?')} disabled={busy} className="inline-flex items-center gap-1 rounded-lg px-2 py-2 text-xs font-semibold text-red-700"><Trash2 className="h-4 w-4" aria-hidden />Remove</button>}
            {item.permalink && <a href={item.permalink} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-700 underline">See it <ExternalLink className="h-3.5 w-3.5" aria-hidden /></a>}
          </>
        )}
      </div>
    </li>
  );
}

function AddPanel({ blogDrafts, onAdded }: { blogDrafts: DeskData['blogDrafts']; onAdded: () => void }) {
  const [tab, setTab] = useState<'post' | 'paste' | 'blog'>('post');
  const [caption, setCaption] = useState('');
  const [channels, setChannels] = useState<Channel[]>(['INSTAGRAM', 'FACEBOOK']);
  const [when, setWhen] = useState('');
  const [note, setNote] = useState('');
  const [photos, setPhotos] = useState<string[]>([]);
  const [video, setVideo] = useState<string | null>(null);
  const [pasted, setPasted] = useState('');
  const [blogId, setBlogId] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const run = async (body: Record<string, unknown>, done: () => void) => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await call('/api/admin/content', 'POST', body);
      setMsg({ ok: true, text: r?.added ? `${r.added} item${r.added === 1 ? '' : 's'} added as drafts.` : 'Added.' });
      done();
      onAdded();
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : 'Could not add.' });
    } finally {
      setBusy(false);
    }
  };
  const at = () => (when ? fromIndiaLocal(when)?.toISOString() ?? null : null);
  const tabBtn = (id: typeof tab, label: string) => (
    <button type="button" onClick={() => { setTab(id); setMsg(null); }} className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${tab === id ? 'bg-gray-900 text-white' : 'text-gray-700 hover:bg-gray-100'}`} aria-pressed={tab === id}>{label}</button>
  );
  const input = 'mt-1 block w-full rounded-lg border border-gray-300 p-2 text-sm';

  return (
    <section className="rounded-2xl border border-gray-200 bg-white p-4 sm:p-5" aria-label="Add to the desk">
      <h2 className="text-base font-bold text-gray-900">Add</h2>
      <div className="mt-2 flex flex-wrap gap-1">{tabBtn('post', 'Write a post')}{tabBtn('paste', 'Paste a plan')}{tabBtn('blog', 'Schedule an article')}</div>

      {tab === 'post' && (
        <div className="mt-3 space-y-3">
          <fieldset className="flex flex-wrap gap-4 text-sm">
            <legend className="sr-only">Where it goes</legend>
            {(['INSTAGRAM', 'FACEBOOK'] as const).map((c) => (
              <label key={c} className="inline-flex items-center gap-2"><input type="checkbox" checked={channels.includes(c)} onChange={(e) => setChannels((v) => (e.target.checked ? [...v, c] : v.filter((x) => x !== c)))} />{CHANNEL[c].label}</label>
            ))}
          </fieldset>
          <label className="block text-xs font-medium text-gray-700">Caption
            <textarea value={caption} onChange={(e) => setCaption(e.target.value)} rows={5} maxLength={2200} className={input} />
          </label>
          <div className="space-y-2">
            {(photos.length > 0 || video) && (
              <div className="flex flex-wrap items-center gap-2">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {photos.map((u) => <img loading="lazy" decoding="async" key={u} src={thumb(u)} alt="" className="h-24 w-20 rounded-lg object-cover" />)}
                {video && <video src={video} className="h-24 w-20 rounded-lg bg-black object-cover" />}
                <button type="button" onClick={() => { setPhotos([]); setVideo(null); }} className="text-xs font-semibold text-red-700">Remove</button>
              </div>
            )}
            <UploadButtons allowVideo={photos.length === 0} onUploaded={async (url, kind) => { if (kind === 'video') { setVideo(url); setPhotos([]); } else setPhotos((p) => [...p, url].slice(0, 10)); }} />
            <p className="text-xs text-gray-500">No photo yet? Add it later. The post waits as “Needs your upload”.</p>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="text-xs font-medium text-gray-700">Time (India)<input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} className={input} /></label>
            <label className="text-xs font-medium text-gray-700">Note for the team (never posted)<input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} className={input} /></label>
          </div>
          <button type="button" disabled={busy} onClick={() => run({ action: 'add-posts', posts: [{ caption, channels, imageUrls: photos, videoUrl: video, scheduledFor: at(), note }] }, () => { setCaption(''); setPhotos([]); setVideo(null); setNote(''); })} className="rounded-lg bg-gray-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40">Add as draft</button>
        </div>
      )}

      {tab === 'paste' && (
        <div className="mt-3 space-y-2">
          <p className="text-xs text-gray-600">Paste the plan Claude or the drafting agent wrote. Posts are split by a line of <code>---</code>. In each post, <code>to:</code> says where it goes (instagram, facebook or both), <code>when:</code> gives the time, for example 2026-12-28 19:00, <code>photos:</code> gives the photo links (leave it out if you will upload them), and <code>note:</code> is for the team. The rest is the caption.</p>
          <textarea value={pasted} onChange={(e) => setPasted(e.target.value)} rows={10} className={`${input} font-mono text-xs`} aria-label="Pasted plan" />
          <button type="button" disabled={busy || !pasted.trim()} onClick={() => run({ action: 'add-posts', pasted }, () => setPasted(''))} className="rounded-lg bg-gray-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40">Add all as drafts</button>
        </div>
      )}

      {tab === 'blog' && (
        <div className="mt-3 space-y-3">
          {blogDrafts.length === 0 ? (
            <p className="text-sm text-gray-600">No draft articles to schedule. Write one in <Link className="font-semibold underline" href="/admin/blogs/new">Blog → New</Link>, save it as a draft, and it appears here.</p>
          ) : (
            <>
              <label className="block text-xs font-medium text-gray-700">Draft article
                <select value={blogId} onChange={(e) => setBlogId(e.target.value)} className={input}>
                  <option value="">Pick one…</option>
                  {blogDrafts.map((b) => <option key={b.id} value={b.id}>{b.title}</option>)}
                </select>
              </label>
              <label className="block text-xs font-medium text-gray-700">Publish at (India)<input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} className={input} /></label>
              <button type="button" disabled={busy || !blogId} onClick={() => run({ action: 'add-blog', blogId, scheduledFor: at() }, () => setBlogId(''))} className="rounded-lg bg-gray-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40">Add to the desk</button>
            </>
          )}
        </div>
      )}
      {msg && <p role={msg.ok ? 'status' : 'alert'} className={`mt-2 text-sm ${msg.ok ? 'text-emerald-700' : 'text-red-600'}`}>{msg.text}</p>}
    </section>
  );
}

export default function ContentDeskClient({ notice }: { notice: { connected?: string; error?: string } }) {
  const [data, setData] = useState<DeskData | null>(null);
  const [loadError, setLoadError] = useState('');
  const [week, setWeek] = useState(() => mondayKey(new Date()));
  const [weekBusy, setWeekBusy] = useState(false);
  const [weekMsg, setWeekMsg] = useState('');
  const [news, setNews] = useState<{ id: string; title: string; body: string }[]>([]);
  const [agentBusy, setAgentBusy] = useState(false);
  const [agentMsg, setAgentMsg] = useState('');

  const load = useCallback(async () => {
    try {
      setData(await call('/api/admin/content', 'GET'));
      setLoadError('');
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : 'Could not load the content desk.');
    }
  }, []);
  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);
  // the agent's notifications: shown once here, then marked read
  useEffect(() => {
    const t = setTimeout(async () => {
      const list = await call('/api/admin/content/notifications', 'GET').catch(() => []);
      if (Array.isArray(list) && list.length) {
        setNews(list);
        await call('/api/admin/content/notifications', 'POST', {}).catch(() => undefined);
      }
    }, 0);
    return () => clearTimeout(t);
  }, []);

  const runAgent = async () => {
    setAgentBusy(true);
    setAgentMsg('');
    try {
      const r = await call('/api/admin/content', 'POST', { action: 'run-agent' });
      setAgentMsg(r.created ? `New drafts: “${r.title}”. They are on tomorrow below.` : r.reason ?? 'Nothing new.');
      await load();
    } catch (e) {
      setAgentMsg(e instanceof Error ? e.message : 'The agent could not write drafts.');
    } finally {
      setAgentBusy(false);
    }
  };

  const { days, unscheduled, history, ready, waiting } = useMemo(() => {
    const items = data?.items ?? [];
    const open = items.filter((i) => ['DRAFT', 'APPROVED', 'PUBLISHING', 'FAILED'].includes(i.status));
    const inWeek = open.filter((i) => i.scheduledFor && dayKey(i.scheduledFor) >= week && dayKey(i.scheduledFor) < addDays(week, 7));
    const days = Array.from({ length: 7 }, (_, n) => addDays(week, n)).map((key) => ({ key, items: inWeek.filter((i) => dayKey(i.scheduledFor!) === key) }));
    const drafts = inWeek.filter((i) => i.status === 'DRAFT');
    return {
      days,
      unscheduled: open.filter((i) => !i.scheduledFor),
      history: items.filter((i) => i.status === 'PUBLISHED' || i.status === 'CANCELLED' || i.status === 'REJECTED'),
      ready: drafts.filter((i) => !i.needsUpload).length,
      waiting: drafts.filter((i) => i.needsUpload).length,
    };
  }, [data, week]);

  const approveWeek = async () => {
    if (!window.confirm(`Approve ${ready} item${ready === 1 ? '' : 's'} for this week? Each goes public at its time.`)) return;
    setWeekBusy(true);
    setWeekMsg('');
    try {
      const r = await call('/api/admin/content', 'POST', { action: 'approve-week', weekOf: new Date(`${week}T06:30:00Z`).toISOString() });
      setWeekMsg(`${r.approved} approved.${r.waitingForUpload ? ` ${r.waitingForUpload} still need your upload.` : ''}`);
      await load();
    } catch (e) {
      setWeekMsg(e instanceof Error ? e.message : 'Could not approve.');
    } finally {
      setWeekBusy(false);
    }
  };
  const disconnect = async (platform: 'INSTAGRAM' | 'FACEBOOK') => {
    if (!window.confirm(`Disconnect ${platform === 'INSTAGRAM' ? 'Instagram' : 'the Facebook Page'}? Approved posts wait until it is connected again.`)) return;
    await call('/api/admin/content', 'POST', { action: 'disconnect', platform }).catch(() => undefined);
    await load();
  };

  const ig = data?.instagram;
  return (
    <div className="mx-auto max-w-5xl space-y-5 p-4 sm:p-6">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Content</h1>
        <p className="text-sm text-gray-500">Instagram, Facebook and the blog in one place. Drafts are written for you. Add a photo or video where one is needed, change anything you like, then approve the week. Nothing goes public before you approve it.</p>
      </div>
      {notice.connected && <p role="status" className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">Connected {notice.connected}.</p>}
      {notice.error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{notice.error}</p>}
      {loadError && <p role="alert" className="text-sm text-red-600">{loadError}</p>}
      {news.length > 0 && (
        <div role="status" className="rounded-xl border border-violet-200 bg-violet-50 p-3 text-sm text-violet-900">
          <p className="flex items-center gap-1.5 font-semibold"><Bell className="h-4 w-4" aria-hidden />{news.length === 1 ? 'New from the content agent' : `${news.length} updates from the content agent`}</p>
          <ul className="mt-1 list-disc pl-5 text-xs">{news.map((n) => <li key={n.id}>{n.body}</li>)}</ul>
        </div>
      )}

      <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-violet-200 bg-white p-4" aria-label="Content agent">
        <div>
          <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-violet-700"><Sparkles className="h-4 w-4" aria-hidden />Content agent</p>
          <p className="mt-1 text-xs text-gray-600">{data?.agent?.configured
            ? 'Every morning it writes tomorrow’s Instagram and Facebook post (Shaadi Shopping most days, Vivah OS on Wednesdays and Saturdays) and tells you here. It never posts: you approve, edit or reject with a reason, and it writes a new version.'
            : 'Waiting for its key on the server (one time). Until then nothing is written.'}</p>
          {agentMsg && <p role="status" className="mt-1 text-xs text-gray-800">{agentMsg}</p>}
        </div>
        {data?.agent?.configured && <button type="button" onClick={runAgent} disabled={agentBusy} className="inline-flex items-center gap-1.5 rounded-lg bg-violet-700 px-3 py-2 text-sm font-semibold text-white disabled:opacity-40"><Sparkles className="h-4 w-4" aria-hidden />{agentBusy ? 'Writing… (about a minute)' : 'Write today’s drafts now'}</button>}
      </section>

      <section className="grid gap-3 sm:grid-cols-3" aria-label="Accounts">
        <div className="rounded-xl border border-gray-200 bg-white p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-pink-700">Instagram</p>
          {!data ? <p className="mt-1 text-sm text-gray-400">Loading…</p> : ig?.account ? (
            <>
              <p className="mt-1 text-sm font-semibold text-gray-900">{ig.account.name}</p>
              <p className="text-xs text-gray-500">Connected. It stays connected on its own.</p>
              <button type="button" onClick={() => disconnect('INSTAGRAM')} className="mt-2 text-xs font-semibold text-red-700">Disconnect</button>
            </>
          ) : ig?.configured ? (
            // a full page visit (not a client-side link): the server sends the browser on to Instagram's own sign-in page
            <button type="button" onClick={() => window.location.assign('/api/admin/content/instagram/connect')} className="mt-2 inline-flex rounded-lg bg-pink-600 px-3 py-2 text-sm font-semibold text-white">Connect Instagram</button>
          ) : (
            <p className="mt-1 text-xs text-gray-600">Waiting for the Instagram app to be set up on the server (one time, about 15 minutes).</p>
          )}
        </div>
        <div className="rounded-xl border border-gray-200 bg-white p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-blue-700">Facebook Page</p>
          {!data ? <p className="mt-1 text-sm text-gray-400">Loading…</p> : data.facebook.account ? (
            <>
              <p className="mt-1 text-sm font-semibold text-gray-900">{data.facebook.account.name}</p>
              <p className="text-xs text-gray-500">Connected. Approved Facebook posts go out at their time.</p>
              <button type="button" onClick={() => disconnect('FACEBOOK')} className="mt-2 text-xs font-semibold text-red-700">Disconnect</button>
            </>
          ) : data.facebook.configured ? (
            // a full page visit: the server sends the browser on to Facebook's own sign-in page
            <button type="button" onClick={() => window.location.assign('/api/admin/content/facebook/connect')} className="mt-2 inline-flex rounded-lg bg-blue-600 px-3 py-2 text-sm font-semibold text-white">Connect Facebook Page</button>
          ) : (
            <p className="mt-1 text-xs text-gray-600">Waiting for Facebook to be set up on the server. Approved Facebook posts wait until the Page is connected.</p>
          )}
        </div>
        <div className="rounded-xl border border-gray-200 bg-white p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700">Blog</p>
          <p className="mt-1 text-xs text-gray-600">Always on. Approved articles are published at their time.</p>
        </div>
      </section>

      <section className="rounded-2xl border border-gray-200 bg-white p-4 sm:p-5" aria-label="This week">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => setWeek((w) => addDays(w, -7))} className="rounded-lg border border-gray-300 p-1.5" aria-label="Previous week"><ChevronLeft className="h-4 w-4" /></button>
            <p className="flex items-center gap-1.5 text-sm font-bold text-gray-900"><CalendarDays className="h-4 w-4" aria-hidden />Week of {dayLabel(week)}</p>
            <button type="button" onClick={() => setWeek((w) => addDays(w, 7))} className="rounded-lg border border-gray-300 p-1.5" aria-label="Next week"><ChevronRight className="h-4 w-4" /></button>
          </div>
          <div className="text-right">
            <button type="button" onClick={approveWeek} disabled={weekBusy || ready === 0} className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40"><Check className="h-4 w-4" aria-hidden />Approve week ({ready})</button>
            {waiting > 0 && <p className="mt-1 text-xs text-amber-800">{waiting} still need your photo or video</p>}
            {weekMsg && <p role="status" className="mt-1 text-xs text-gray-700">{weekMsg}</p>}
          </div>
        </div>
        <div className="mt-4 space-y-5">
          {days.map((d) => (
            <div key={d.key}>
              <h3 className="text-xs font-bold uppercase tracking-wide text-gray-500">{dayLabel(d.key)}</h3>
              {d.items.length === 0 ? <p className="mt-1 text-xs text-gray-400">Nothing planned.</p> : (
                <ul className="mt-2 space-y-3">{d.items.map((i) => <ItemCard key={`${i.id}-${i.status}-${i.caption.length}-${i.imageUrls.length}-${i.videoUrl ?? ''}`} item={i} onChange={load} />)}</ul>
              )}
            </div>
          ))}
        </div>
      </section>

      {unscheduled.length > 0 && (
        <section className="rounded-2xl border border-gray-200 bg-white p-4 sm:p-5" aria-label="No time set">
          <h2 className="text-base font-bold text-gray-900">No time set</h2>
          <p className="text-xs text-gray-500">Approved items without a time go out on the next run. Give them a time with Edit if you would rather plan them.</p>
          <ul className="mt-3 space-y-3">{unscheduled.map((i) => <ItemCard key={`${i.id}-${i.status}-${i.caption.length}-${i.imageUrls.length}`} item={i} onChange={load} />)}</ul>
        </section>
      )}

      {data && <AddPanel blogDrafts={data.blogDrafts} onAdded={load} />}

      {history.length > 0 && (
        <section className="rounded-2xl border border-gray-200 bg-white p-4 sm:p-5" aria-label="Published">
          <h2 className="text-base font-bold text-gray-900">Published, rejected and removed</h2>
          <ul className="mt-3 space-y-3">{history.map((i) => <ItemCard key={i.id} item={i} onChange={load} />)}</ul>
        </section>
      )}
    </div>
  );
}
