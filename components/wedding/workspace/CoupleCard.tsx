'use client';

import { useState } from 'react';
import type { WeddingWorkspace } from './types';
import { EVENT_KINDS, eventLabel } from '@/lib/venue/enquiry';

const inputClass =
  'w-full px-3 py-1.5 border border-gray-200 rounded-lg text-sm focus:border-amber-400 focus:ring-2 focus:ring-amber-100 outline-none transition-all bg-gray-50 focus:bg-white';

// Empty-safe by design — the conversion dialog doesn't capture couple names
// (domain-model.md §5.1's dialog fields are Date/City/Venue/Coordinator/
// Notes/Token only), so this is always empty right after conversion and gets
// filled in from inside the Workspace.
// 19 Dec 2026: also what the event is (staff change it here; every document follows), and the names are asked in the event's own
// words — "Bride" and "Groom" only for a wedding.
export default function CoupleCard({
  couple,
  onSave,
  eventType = null,
  onSaveEventType,
}: {
  couple: WeddingWorkspace['couple'];
  onSave: (input: { brideName?: string; groomName?: string; bridePhone?: string; groomPhone?: string }) => Promise<void>;
  eventType?: string | null;
  onSaveEventType?: (eventType: string) => Promise<void>;
}) {
  const isWedding = (eventType ?? 'wedding').toLowerCase() === 'wedding';
  const first = isWedding ? 'Bride' : 'Customer';
  const second = isWedding ? 'Groom' : 'Second contact (optional)';
  const [kind, setKind] = useState((eventType ?? 'wedding').toLowerCase());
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

  const handleSave = async () => {
    setSubmitting(true);
    try {
      await onSave({
        brideName: brideName.trim() || undefined,
        bridePhone: bridePhone.trim() || undefined,
        groomName: groomName.trim() || undefined,
        groomPhone: groomPhone.trim() || undefined,
      });
      setEditing(false);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="bg-white rounded-2xl border border-gray-100 p-5">
      <div className="flex items-center justify-between mb-2">
        <h2 className="text-sm font-semibold text-gray-900">{isWedding ? 'Couple' : 'Customer'}</h2>
        {!editing && (
          <button onClick={() => setEditing(true)} className="text-xs text-amber-600 hover:underline">
            {couple ? 'Edit' : 'Add details'}
          </button>
        )}
      </div>

      {onSaveEventType && (
        <label className="mb-3 block text-xs text-gray-500">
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
      {editing ? (
        <div className="space-y-2">
          <input value={brideName} onChange={(e) => setBrideName(e.target.value)} placeholder={`${first} name`} className={inputClass} />
          <input value={bridePhone} onChange={(e) => setBridePhone(e.target.value)} placeholder={`${first} phone`} className={inputClass} />
          <input value={groomName} onChange={(e) => setGroomName(e.target.value)} placeholder={`${second.replace(' (optional)', '')} name`} className={inputClass} />
          <input value={groomPhone} onChange={(e) => setGroomPhone(e.target.value)} placeholder={`${second.replace(' (optional)', '')} phone`} className={inputClass} />
          <div className="flex gap-2 pt-1">
            <button onClick={handleSave} disabled={submitting} className="px-3 py-1.5 rounded-lg text-xs font-medium bg-amber-500 text-white disabled:opacity-40">
              Save
            </button>
            <button onClick={() => setEditing(false)} className="px-3 py-1.5 rounded-lg text-xs font-medium text-gray-500">
              Cancel
            </button>
          </div>
        </div>
      ) : couple && (couple.brideName || couple.groomName) ? (
        <div className="text-sm space-y-1">
          {couple.brideName && <p className="text-gray-900">{couple.brideName} {couple.bridePhone && <span className="text-gray-400">· {couple.bridePhone}</span>}</p>}
          {couple.groomName && <p className="text-gray-900">{couple.groomName} {couple.groomPhone && <span className="text-gray-400">· {couple.groomPhone}</span>}</p>}
        </div>
      ) : (
        <p className="text-sm text-gray-400">{isWedding ? 'No couple details yet.' : 'No customer details yet.'}</p>
      )}
    </div>
  );
}
