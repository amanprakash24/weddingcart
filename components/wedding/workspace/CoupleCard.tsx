'use client';

import { useState } from 'react';
import type { WeddingWorkspace } from './types';
import { EVENT_KINDS, eventLabel } from '@/lib/venue/enquiry';
import { eventPeopleWords } from '@/lib/wedding/eventNames';

const inputClass =
  'w-full px-3 py-1.5 border border-gray-200 rounded-lg text-sm focus:border-amber-400 focus:ring-2 focus:ring-amber-100 outline-none transition-all bg-gray-50 focus:bg-white';

// Empty-safe by design — the conversion dialog doesn't capture couple names
// (domain-model.md §5.1's dialog fields are Date/City/Venue/Coordinator/
// Notes/Token only), so this is always empty right after conversion and gets
// filled in from inside the Workspace.
// 19 Dec 2026: also what the event is (staff change it here; every document follows), and whose event it is, asked in the event's
// own words. The person who enquired is shown apart — often a parent or relative, not the people the event is for.
export default function CoupleCard({
  couple,
  onSave,
  eventType = null,
  onSaveEventType,
  enquiredBy = null,
}: {
  couple: WeddingWorkspace['couple'];
  onSave: (input: { brideName?: string; groomName?: string; bridePhone?: string; groomPhone?: string }) => Promise<void>;
  eventType?: string | null;
  onSaveEventType?: (eventType: string) => Promise<void>;
  enquiredBy?: { name: string | null; phone: string | null } | null;
}) {
  const [kind, setKind] = useState((eventType ?? 'wedding').toLowerCase());
  const words = eventPeopleWords(kind);
  const [kindError, setKindError] = useState<string | null>(null);
  const [savingKind, setSavingKind] = useState(false);
  const saveKind = async (next: string) => {
    setKind(next);
    if (!onSaveEventType) return;
    setSavingKind(true);
    setKindError(null);
    try {
      await onSaveEventType(next);
    } catch (e) {
      setKind((eventType ?? 'wedding').toLowerCase());
      setKindError(e instanceof Error ? e.message : 'Could not save. Please try again.');
    } finally {
      setSavingKind(false);
    }
  };
  const [editing, setEditing] = useState(false);
  const [brideName, setBrideName] = useState(couple?.brideName ?? '');
  const [bridePhone, setBridePhone] = useState(couple?.bridePhone ?? '');
  const [groomName, setGroomName] = useState(couple?.groomName ?? '');
  const [groomPhone, setGroomPhone] = useState(couple?.groomPhone ?? '');
  const [submitting, setSubmitting] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const startEditing = () => {
    setBrideName(couple?.brideName ?? '');
    setBridePhone(couple?.bridePhone ?? '');
    setGroomName(couple?.groomName ?? '');
    setGroomPhone(couple?.groomPhone ?? '');
    setSaveError(null);
    setEditing(true);
  };
  const handleSave = async () => {
    setSubmitting(true);
    setSaveError(null);
    try {
      // Every field is sent: an emptied one is cleared.
      await onSave({ brideName: brideName.trim(), bridePhone: bridePhone.trim(), groomName: groomName.trim(), groomPhone: groomPhone.trim() });
      setEditing(false);
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : 'Could not save. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };
  const hasNames = !!(couple?.brideName?.trim() || couple?.groomName?.trim());
  const field = (label: string, value: string, set: (v: string) => void, opts: { phone?: boolean } = {}) => (
    <label className="grid gap-1 text-xs text-gray-600">
      {label}
      <input value={value} onChange={(e) => set(e.target.value)} inputMode={opts.phone ? 'tel' : undefined} className={`${inputClass} min-h-10`} />
    </label>
  );

  return (
    <div className="bg-white rounded-2xl border border-gray-100 p-5">
      {onSaveEventType && (
        <label className="mb-4 block text-xs text-gray-500">
          What is the event?
          <select
            aria-label="What is the event?"
            value={EVENT_KINDS.some((k) => k.id === kind) ? kind : 'other'}
            disabled={savingKind}
            onChange={(e) => saveKind(e.target.value)}
            className="mt-1 min-h-10 w-full rounded-lg border border-gray-200 bg-white px-2.5 text-sm text-gray-900"
          >
            {EVENT_KINDS.map((k) => (
              <option key={k.id} value={k.id}>{k.label}</option>
            ))}
          </select>
          <span className="mt-1 block text-[11px] text-gray-400">{savingKind ? 'Saving…' : `Invoices, receipts and messages say “${eventLabel(kind)}”.`}</span>
          {kindError && <span role="alert" className="mt-1 block text-[11px] text-red-600">{kindError}</span>}
        </label>
      )}

      <div className="flex items-center justify-between mb-1">
        <h2 className="text-sm font-semibold text-gray-900">{words.heading}</h2>
        {!editing && (
          <button onClick={startEditing} className="min-h-10 px-1 text-xs font-semibold text-amber-700 hover:underline">
            {hasNames ? 'Change names' : 'Add names'}
          </button>
        )}
      </div>
      <p className="mb-2 text-[11px] text-gray-500">These names show on this page, the customer’s My Event, invitations and vendor work orders. The name on invoices is set apart under Money → Invoices billed to.</p>

      {editing ? (
        <div className="grid gap-2">
          <div className="grid gap-2 sm:grid-cols-2">
            {field(`${words.first} name`, brideName, setBrideName)}
            {field(`${words.first} phone (optional)`, bridePhone, setBridePhone, { phone: true })}
            {field(`${words.second} name${words.secondOptional ? ' (optional)' : ''}`, groomName, setGroomName)}
            {field(`${words.second} phone (optional)`, groomPhone, setGroomPhone, { phone: true })}
          </div>
          <p className="text-[11px] text-gray-400">Empty a box to remove it. The change is kept in Files &amp; History.</p>
          {saveError && <p role="alert" className="text-xs text-red-600">{saveError}</p>}
          <div className="flex gap-2 pt-1">
            <button onClick={handleSave} disabled={submitting} className="min-h-10 px-4 rounded-lg text-sm font-semibold bg-amber-500 text-white disabled:opacity-40">
              {submitting ? 'Saving…' : 'Save names'}
            </button>
            <button onClick={() => setEditing(false)} className="min-h-10 px-3 rounded-lg text-sm text-gray-500">
              Cancel
            </button>
          </div>
        </div>
      ) : hasNames ? (
        <div className="text-sm space-y-1">
          {couple?.brideName && <p className="text-gray-900"><span className="text-xs text-gray-400">{words.first}: </span>{couple.brideName} {couple.bridePhone && <span className="text-gray-400">· {couple.bridePhone}</span>}</p>}
          {couple?.groomName && <p className="text-gray-900"><span className="text-xs text-gray-400">{words.second}: </span>{couple.groomName} {couple.groomPhone && <span className="text-gray-400">· {couple.groomPhone}</span>}</p>}
        </div>
      ) : (
        <p className="text-sm text-amber-700">Not added yet — until then the event is shown by the enquiry person’s name.</p>
      )}

      {enquiredBy && (enquiredBy.name || enquiredBy.phone) && (
        <p className="mt-3 border-t border-gray-100 pt-3 text-xs text-gray-500">
          Enquired by <span className="font-medium text-gray-800">{enquiredBy.name || 'customer'}</span>{enquiredBy.phone && <> · {enquiredBy.phone}</>} — the contact, who may be a parent or relative.
        </p>
      )}
    </div>
  );
}
