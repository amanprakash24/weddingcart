'use client';

import { useEffect, useState } from 'react';
import { Archive, Check, ChevronDown, ChevronUp, Copy, History, Pause, RotateCcw, Undo2, X, MessageSquare } from 'lucide-react';
import type { ApplicationStatus } from '@/generated/prisma/enums';
import { allowedNext, checkStatusChange, MESSAGE_LIMITS, REASON_LIMITS, STATUS_LABEL, statusFromWire, statusToWire } from '@/lib/vendorApplication/status';

// What the team can do with one vendor registration, and its history (vendor registration plan, PR 1, 8 Dec 2026). The rules —
// which buttons, when a reason is needed — come from lib/vendorApplication/status.ts, the same rules the API enforces.
// No browser pop-ups: a reason or message is typed in the panel that opens under the buttons.

type Answer = { success?: boolean; error?: string; loginCode?: string; existingLogin?: boolean; resumePath?: string };
type HistoryRow = { id: string; kind: string; fromStatus: string | null; toStatus: string; reason: string | null; message: string | null; actorName: string | null; createdAt: string };

export interface ApplicationActionsProps {
  id: string;
  status: string; // as the API sends it: 'new', 'on_hold', …
  isFounder: boolean;
  // Changes when something else on the card changed the history (a photo decision): an open history list reloads.
  historyVersion?: string;
  // The review page (PR 7): the message Request info starts from, and the vendor's mobile for the WhatsApp button.
  suggestedMessage?: string;
  ownerPhone?: string;
  acceptNewer?: boolean; // an update reviewed against the newer current version (PR 8)
  isUpdate?: boolean; // a change to a live listing: "Approve update", not "Approve & List"
  onChanged: (answer: Answer) => void | Promise<void>;
}

// "Open WhatsApp" on the team member's own phone, to the vendor's mobile, with the message and link filled in (decision 5).
export function whatsAppLink(phone: string | undefined, text: string): string {
  const digits = (phone ?? '').replace(/\D/g, '').slice(-10);
  return `https://wa.me/${digits.length === 10 ? `91${digits}` : ''}?text=${encodeURIComponent(text)}`;
}

const BUTTON: Record<ApplicationStatus, { label: string; icon: typeof Check; tone: string; needs: 'nothing' | 'reason' | 'message' | 'note' }> = {
  APPROVED: { label: 'Approve & List', icon: Check, tone: 'border-emerald-300 text-emerald-700 hover:bg-emerald-50', needs: 'nothing' },
  ON_HOLD: { label: 'Hold', icon: Pause, tone: 'border-amber-300 text-amber-700 hover:bg-amber-50', needs: 'note' },
  INFO_NEEDED: { label: 'Request info', icon: MessageSquare, tone: 'border-sky-300 text-sky-700 hover:bg-sky-50', needs: 'message' },
  NEW: { label: 'Move back to New', icon: Undo2, tone: 'border-gray-200 text-gray-600 hover:bg-gray-50', needs: 'nothing' },
  REJECTED: { label: 'Reject', icon: X, tone: 'border-red-200 text-red-600 hover:bg-red-50', needs: 'reason' },
  ARCHIVED: { label: 'Archive', icon: Archive, tone: 'border-gray-200 text-rose-600 hover:bg-rose-50', needs: 'reason' },
};

const ORDER: ApplicationStatus[] = ['APPROVED', 'ON_HOLD', 'INFO_NEEDED', 'NEW', 'REJECTED', 'ARCHIVED'];

const PROMPT: Partial<Record<ApplicationStatus, { title: string; placeholder: string }>> = {
  ON_HOLD: { title: 'Why is it on hold? (optional)', placeholder: 'e.g. Waiting for our site visit on Saturday' },
  INFO_NEEDED: { title: 'Message for the vendor — what they need to add', placeholder: 'e.g. Please send two more photos of the hall and its seated capacity.' },
  REJECTED: { title: 'Why is it rejected? (needed)', placeholder: 'e.g. Photos are not of this venue' },
  ARCHIVED: { title: 'Why archive it? (needed) — it is kept, never erased', placeholder: 'e.g. Duplicate of an earlier registration' },
};

const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });

function historyLine(row: HistoryRow): string {
  const to = STATUS_LABEL[statusFromWire(row.toStatus) ?? 'NEW'];
  if (row.kind === 'MEDIA' || row.kind === 'EDIT') return row.message ?? 'Changed by the team'; // "Photo 2 rejected", "Approved 3 photos and the video"
  if (row.kind === 'RECORDED') return `${to} when review history began`;
  if (row.kind === 'RESTORED') return `Restored to ${to}`;
  if (row.kind === 'RESUBMITTED') return row.message ?? 'The vendor sent more information';
  if (row.kind === 'REQUESTED') return `Update requested: ${row.message ?? 'a change to the public listing'}`;
  return to === 'Approved' ? 'Approved and listed' : `Moved to ${to}`;
}

export default function ApplicationActions({ id, status, isFounder, historyVersion, suggestedMessage, ownerPhone, acceptNewer, isUpdate, onChanged }: ApplicationActionsProps) {
  const current = statusFromWire(status) ?? 'NEW';
  const [open, setOpen] = useState<ApplicationStatus | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sentMessage, setSentMessage] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [history, setHistory] = useState<HistoryRow[] | null>(null);
  const [showHistory, setShowHistory] = useState(false);

  async function loadHistory() {
    const res = await fetch(`/api/vendor-applications/${id}/history`, { cache: 'no-store' }).catch(() => null);
    const body = res ? await res.json().catch(() => ({})) : {};
    if (body.success) setHistory(body.data);
    else setError(body.error ?? 'Could not load the history.');
  }

  useEffect(() => {
    if (!showHistory) return;
    let live = true;
    fetch(`/api/vendor-applications/${id}/history`, { cache: 'no-store' })
      .then((res) => res.json())
      .then((body) => { if (live && body.success) setHistory(body.data); })
      .catch(() => {});
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reload only when the card's photo decisions change
  }, [historyVersion]);

  async function change(to: ApplicationStatus) {
    const needs = BUTTON[to].needs;
    const input = { to, reason: needs === 'reason' || needs === 'note' ? text : null, message: needs === 'message' ? text : null };
    const check = checkStatusChange(current, input);
    if (!check.ok) return setError(check.error);
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/vendor-applications/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: statusToWire(to), reason: input.reason, message: input.message, ...(acceptNewer ? { acceptNewer: true } : {}) }),
      });
      const body: Answer = await res.json().catch(() => ({}));
      if (!res.ok || !body.success) return setError(body.error ?? 'Could not save. Please try again.');
      if (to === 'INFO_NEEDED') {
        const link = body.resumePath ? `${window.location.origin}${body.resumePath}` : null;
        setSentMessage(link ? `${check.message}\n\nAdd the details here (this link works for 14 days):\n${link}` : check.message);
      }
      setOpen(null);
      setText('');
      if (showHistory) await loadHistory();
      await onChanged(body);
    } catch {
      setError('Could not reach the server. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  async function restore() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/vendor-applications/${id}/restore`, { method: 'POST' });
      const body: Answer = await res.json().catch(() => ({}));
      if (!res.ok || !body.success) return setError(body.error ?? 'Could not restore. Please try again.');
      if (showHistory) await loadHistory();
      await onChanged(body);
    } finally {
      setBusy(false);
    }
  }

  function choose(to: ApplicationStatus) {
    setError(null);
    if (BUTTON[to].needs === 'nothing') return void change(to);
    setOpen(open === to ? null : to);
    setText(to === 'INFO_NEEDED' && suggestedMessage ? suggestedMessage : '');
  }

  async function copyMessage() {
    if (!sentMessage) return;
    try {
      await navigator.clipboard.writeText(sentMessage);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError('Could not copy. Select the message and copy it by hand.');
    }
  }

  const next = ORDER.filter((s) => allowedNext(current).includes(s));
  const limit = open === 'INFO_NEEDED' ? MESSAGE_LIMITS.max : REASON_LIMITS.max;

  return (
    <div className="mt-4 border-t border-gray-100 pt-3">
      <div className="flex flex-wrap items-center gap-2">
        {next.map((s) => {
          const b = BUTTON[s];
          const Icon = b.icon;
          return (
            <button
              key={s}
              type="button"
              disabled={busy}
              aria-expanded={b.needs === 'nothing' ? undefined : open === s}
              onClick={() => choose(s)}
              className={`inline-flex min-h-9 items-center gap-1.5 rounded-full border bg-white px-3 py-1.5 text-xs font-semibold transition-colors disabled:opacity-50 ${b.tone} ${open === s ? 'ring-2 ring-offset-1 ring-indigo-200' : ''}`}
            >
              <Icon className="h-3.5 w-3.5" aria-hidden /> {busy && b.needs === 'nothing' ? 'Saving…' : isUpdate && s === 'APPROVED' ? 'Approve update' : b.label}
            </button>
          );
        })}
        {current === 'ARCHIVED' &&
          (isFounder ? (
            <button type="button" disabled={busy} onClick={restore} className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-indigo-300 bg-white px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-50 disabled:opacity-50">
              <RotateCcw className="h-3.5 w-3.5" aria-hidden /> {busy ? 'Restoring…' : 'Restore'}
            </button>
          ) : (
            <span className="text-xs text-gray-500">Archived. Only the founder can restore it.</span>
          ))}
        <button
          type="button"
          onClick={async () => {
            const show = !showHistory;
            setShowHistory(show);
            if (show) await loadHistory();
          }}
          aria-expanded={showHistory}
          className="ml-auto inline-flex min-h-9 items-center gap-1 rounded-full px-2 py-1.5 text-xs font-medium text-gray-500 hover:text-gray-800"
        >
          <History className="h-3.5 w-3.5" aria-hidden /> History {showHistory ? <ChevronUp className="h-3 w-3" aria-hidden /> : <ChevronDown className="h-3 w-3" aria-hidden />}
        </button>
      </div>

      {open && PROMPT[open] && (
        <div className="mt-3 rounded-xl border border-gray-200 bg-gray-50 p-3">
          <label htmlFor={`app-${id}-text`} className="mb-1.5 block text-xs font-semibold text-gray-700">{PROMPT[open]!.title}</label>
          <textarea
            id={`app-${id}-text`}
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={limit}
            rows={open === 'INFO_NEEDED' ? 4 : 2}
            placeholder={PROMPT[open]!.placeholder}
            className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100"
          />
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <button type="button" disabled={busy} onClick={() => change(open)} className="min-h-9 rounded-full bg-gray-900 px-4 py-1.5 text-xs font-semibold text-white disabled:opacity-50">
              {busy ? 'Saving…' : `${BUTTON[open].label}`}
            </button>
            <button type="button" disabled={busy} onClick={() => { setOpen(null); setText(''); setError(null); }} className="min-h-9 rounded-full px-3 py-1.5 text-xs font-medium text-gray-600 hover:text-gray-900">
              Cancel
            </button>
            <span className="ml-auto text-[11px] text-gray-400">{text.length}/{limit}</span>
          </div>
        </div>
      )}

      {sentMessage && (
        <div className="mt-3 rounded-xl border border-sky-200 bg-sky-50 p-3">
          <p className="text-xs font-semibold text-sky-800">Saved. Send this message to the vendor on WhatsApp:</p>
          <p className="mt-1 whitespace-pre-wrap text-sm text-sky-900">{sentMessage}</p>
          <div className="mt-2 flex gap-2">
            <button type="button" onClick={copyMessage} className="inline-flex min-h-9 items-center gap-1 rounded-full border border-sky-300 bg-white px-3 py-1.5 text-xs font-semibold text-sky-700">
              <Copy className="h-3.5 w-3.5" aria-hidden /> {copied ? 'Copied' : 'Copy message'}
            </button>
            <a href={whatsAppLink(ownerPhone, sentMessage)} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-9 items-center gap-1 rounded-full bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white">
              Open WhatsApp
            </a>
            <button type="button" onClick={() => setSentMessage(null)} className="min-h-9 rounded-full px-3 py-1.5 text-xs font-medium text-sky-700">Done</button>
          </div>
        </div>
      )}

      {error && <p role="alert" className="mt-2 text-xs font-medium text-red-600">{error}</p>}

      {showHistory && (
        <div className="mt-3">
          {history === null ? (
            <p className="text-xs text-gray-400">Loading history…</p>
          ) : history.length === 0 ? (
            <p className="text-xs text-gray-400">No history yet.</p>
          ) : (
            <ol className="space-y-2 border-l-2 border-gray-100 pl-3">
              {history.map((row) => (
                <li key={row.id} className="text-xs">
                  <p className="font-semibold text-gray-800">{historyLine(row)}</p>
                  <p className="text-gray-400">{when(row.createdAt)} · {row.actorName ?? 'Recorded by the system'}</p>
                  {row.reason && row.kind !== 'RECORDED' && <p className="mt-0.5 text-gray-600">Reason: {row.reason}</p>}
                  {row.message && row.kind !== 'MEDIA' && row.kind !== 'EDIT' && <p className="mt-0.5 whitespace-pre-wrap text-gray-600">Message to vendor: {row.message}</p>}
                </li>
              ))}
            </ol>
          )}
        </div>
      )}
    </div>
  );
}
