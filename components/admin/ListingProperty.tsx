'use client';

import { useEffect, useState } from 'react';
import VenueSectionFields, { draftFromInput, venuePayload, type VenueDraft } from '@/components/vendorCategories/VenueSectionFields';

// "Property, halls and rooms" for a venue listing on the team's Vendors form (vendor registration plan, PR 5b). For a venue listed
// before structured halls it starts from a PROPOSAL read from the listing's old text; nothing is saved until the team confirms.
// Saving matches the business's existing Venue OS halls by name (never duplicated) and makes the listing's one business if it has
// none. Space photos are picked from the listing's own published photos.
type Draft = { saved: boolean; notes: string[]; venue: Parameters<typeof draftFromInput>[0]; photoChoices: string[]; hasBusiness: boolean };

export default function ListingProperty({ vendorId }: { vendorId: string }) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [value, setValue] = useState<VenueDraft | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    let live = true;
    fetch(`/api/vendors/${vendorId}/property`, { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => { if (live && d.success) { setDraft(d.data); setValue(draftFromInput(d.data.venue)); } })
      .catch(() => {});
    return () => { live = false; };
  }, [vendorId]);

  if (!draft || !value) return null;

  async function save() {
    if (!value) return;
    setBusy(true);
    setNote(null);
    try {
      const res = await fetch(`/api/vendors/${vendorId}/property`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(venuePayload(value)) });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body.success) return setNote({ ok: false, text: body.error ?? 'Could not save. Please try again.' });
      setDraft(body.data);
      setValue(draftFromInput(body.data.venue));
      setOpen(false);
      setNote({ ok: true, text: body.data.created ? 'Saved. The listing’s Vivah OS business was made, with these halls.' : 'Saved. Halls matched to the venue’s existing halls.' });
    } catch {
      setNote({ ok: false, text: 'Could not reach the server. Please try again.' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <p className="text-xs text-gray-600">
        {draft.saved
          ? `${value.spaces.length} space${value.spaces.length === 1 ? '' : 's'} shown on the venue page${value.rooms.length ? `, ${value.rooms.length} room type${value.rooms.length === 1 ? '' : 's'}` : ''}.`
          : 'Not set up yet. A proposal has been read from the listing’s text; nothing changes until you save it.'}
      </p>
      {!open && (
        <button type="button" onClick={() => { setOpen(true); setNote(null); }} className="mt-2 min-h-8 rounded-full border border-gray-300 px-3 text-xs font-semibold text-gray-800 hover:border-indigo-400">
          {draft.saved ? 'Edit property, halls and rooms' : 'Review the proposal'}
        </button>
      )}
      {open && (
        <div className="mt-3 rounded-xl border border-gray-200 bg-white p-3">
          {draft.notes.length > 0 && (
            <ul className="mb-3 list-disc rounded-lg bg-amber-50 p-2 pl-6 text-xs text-amber-900">
              {draft.notes.map((n) => <li key={n}>{n}</li>)}
            </ul>
          )}
          <VenueSectionFields value={value} onChange={setValue} photoChoices={draft.photoChoices} />
          <p className="mt-3 text-[11px] text-gray-500">Saving never renames, removes or retires a Venue OS hall, and never touches its dates. A hall left off this list only stops showing on the venue page.</p>
          <div className="mt-2 flex gap-2">
            <button type="button" disabled={busy} onClick={save} className="min-h-8 rounded-full bg-gray-900 px-3 text-xs font-semibold text-white disabled:opacity-40">{busy ? 'Saving…' : draft.saved ? 'Save' : 'Confirm and save'}</button>
            <button type="button" onClick={() => setOpen(false)} className="min-h-8 rounded-full px-2 text-xs text-gray-600">Cancel</button>
          </div>
        </div>
      )}
      {note && <p role={note.ok ? 'status' : 'alert'} className={`mt-1 text-xs ${note.ok ? 'text-emerald-700' : 'text-red-600'}`}>{note.text}</p>}
    </div>
  );
}
