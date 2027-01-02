'use client';

import { useState } from 'react';
import { ImagePlus, Loader2, Plus, Trash2 } from 'lucide-react';
import { type VenueInput, FACILITIES, MAX_ROOM_TYPES, MAX_SPACES, MAX_SPACE_PHOTOS, PROPERTY_TYPES, ROOM_AUDIENCE, SAME_DAY, SHIFTS, SPACE_KINDS } from '@/lib/venue/property';
import { PRICE_TYPES, PRICE_TYPE_LABEL, UNIT_LABEL, unitsFor } from '@/lib/vendorCategories/pricing';

// The Venues section of the registration form (vendor registration plan, PR 5): property, each hall / lawn, room types, and what
// the venue can run on one day. Checked again by the server (lib/venue/property.ts). Space photos upload like the other photos and
// are reviewed one by one; only approved ones reach the hall.

export interface SpaceDraft {
  name: string; kind: string; indoor: '' | 'yes' | 'no'; seatedCapacity: string; floatingCapacity: string; areaSqft: string; airConditioned: boolean;
  amenities: string; photos: string[]; priceType: string; priceUnit: string; priceFrom: string; priceTo: string;
}
export interface RoomDraft {
  name: string; count: string; guestsPerRoom: string; airConditioned: boolean; pricePerNight: string; audience: string;
  complimentary: boolean; complimentaryCount: string; complimentaryCondition: string;
}
export interface VenueDraft {
  propertyType: string; facilities: string[]; parkingCars: string;
  powerBackup: '' | 'yes' | 'no'; alcoholAllowed: '' | 'yes' | 'no'; outsideCaterers: '' | 'yes' | 'no'; outsideDecorators: '' | 'yes' | 'no';
  spaces: SpaceDraft[]; rooms: RoomDraft[];
  sameDayWeddings: string; sameDayShifts: string[]; concurrent: string[]; restrictions: string;
}

const emptySpace = (): SpaceDraft => ({ name: '', kind: 'HALL', indoor: '', seatedCapacity: '', floatingCapacity: '', areaSqft: '', airConditioned: false, amenities: '', photos: [], priceType: '', priceUnit: '', priceFrom: '', priceTo: '' });
const emptyRoom = (): RoomDraft => ({ name: '', count: '', guestsPerRoom: '', airConditioned: true, pricePerNight: '', audience: 'ANYONE', complimentary: false, complimentaryCount: '', complimentaryCondition: '' });
export const emptyVenue = (): VenueDraft => ({
  propertyType: '', facilities: [], parkingCars: '', powerBackup: '', alcoholAllowed: '', outsideCaterers: '', outsideDecorators: '',
  spaces: [emptySpace()], rooms: [], sameDayWeddings: '', sameDayShifts: [], concurrent: [], restrictions: '',
});

const yn = (v: '' | 'yes' | 'no') => (v === 'yes' ? true : v === 'no' ? false : null);
const ynOf = (v: boolean | null | undefined): '' | 'yes' | 'no' => (v === true ? 'yes' : v === false ? 'no' : '');
const str = (v: unknown) => (v === null || v === undefined ? '' : String(v));

// A saved or proposed venue section (from the API) as the form's draft.
export function draftFromInput(v: VenueInput): VenueDraft {
  const p = v.property ?? {};
  return {
    propertyType: str(p.propertyType), facilities: (p.facilities ?? []).map(String), parkingCars: str(p.parkingCars),
    powerBackup: ynOf(p.powerBackup), alcoholAllowed: ynOf(p.alcoholAllowed), outsideCaterers: ynOf(p.outsideCaterers), outsideDecorators: ynOf(p.outsideDecorators),
    spaces: (v.spaces ?? []).map((sp) => ({
      name: str(sp.name), kind: str(sp.kind) || 'HALL', indoor: ynOf(sp.indoor), seatedCapacity: str(sp.seatedCapacity), floatingCapacity: str(sp.floatingCapacity),
      areaSqft: str(sp.areaSqft), airConditioned: sp.airConditioned === true, amenities: (sp.amenities ?? []).map(String).join(', '), photos: (sp.photos ?? []).map(String),
      priceType: str(sp.pricing?.priceType), priceUnit: str(sp.pricing?.priceUnit), priceFrom: str(sp.pricing?.priceFrom), priceTo: str(sp.pricing?.priceTo),
    })),
    rooms: (v.rooms ?? []).map((r) => ({
      name: str(r.name), count: str(r.count), guestsPerRoom: str(r.guestsPerRoom), airConditioned: r.airConditioned !== false, pricePerNight: str(r.pricePerNight),
      audience: str(r.audience) || 'ANYONE', complimentary: r.complimentary === true, complimentaryCount: str(r.complimentaryCount), complimentaryCondition: str(r.complimentaryCondition),
    })),
    sameDayWeddings: str(v.sameDay?.weddings), sameDayShifts: (v.sameDay?.shifts ?? []).map(String), concurrent: (v.sameDay?.concurrent ?? []).map(String), restrictions: str(v.sameDay?.restrictions),
  };
}

// What the API takes.
export function venuePayload(d: VenueDraft) {
  return {
    property: { propertyType: d.propertyType || null, facilities: d.facilities, parkingCars: d.parkingCars || null, powerBackup: yn(d.powerBackup), alcoholAllowed: yn(d.alcoholAllowed), outsideCaterers: yn(d.outsideCaterers), outsideDecorators: yn(d.outsideDecorators) },
    spaces: d.spaces.filter((s) => s.name.trim()).map((s) => ({
      name: s.name, kind: s.kind, indoor: yn(s.indoor), seatedCapacity: s.seatedCapacity || null, floatingCapacity: s.floatingCapacity || null, areaSqft: s.areaSqft || null,
      airConditioned: s.airConditioned, amenities: s.amenities.split(',').map((a) => a.trim()).filter(Boolean), photos: s.photos,
      pricing: s.priceType ? { priceType: s.priceType, priceUnit: s.priceUnit || null, priceFrom: s.priceFrom || null, priceTo: s.priceTo || null } : null,
    })),
    rooms: d.rooms.filter((r) => r.name.trim()).map((r) => ({ ...r, count: r.count || null, guestsPerRoom: r.guestsPerRoom || null, pricePerNight: r.pricePerNight || null, complimentaryCount: r.complimentaryCount || null })),
    sameDay: { weddings: d.sameDayWeddings || null, shifts: d.sameDayShifts, concurrent: d.concurrent, restrictions: d.restrictions },
  };
}

const input = 'w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-amber-300';
const small = 'block text-xs font-medium text-gray-700 mb-1';
const chip = (on: boolean) => `inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-xs font-medium ${on ? 'border-amber-400 bg-amber-50 text-amber-800' : 'border-gray-200 bg-white text-gray-600'}`;
const digits = (v: string) => v.replace(/[^\d]/g, '');

function YesNo({ label, value, onChange, id }: { label: string; value: '' | 'yes' | 'no'; onChange: (v: '' | 'yes' | 'no') => void; id: string }) {
  return (
    <fieldset>
      <legend className={small}>{label}</legend>
      <div className="flex gap-1.5">
        {(['yes', 'no'] as const).map((v) => (
          <label key={v} className={chip(value === v)}>
            <input type="radio" name={id} className="h-3.5 w-3.5 accent-amber-500" checked={value === v} onChange={() => onChange(v)} />
            {v === 'yes' ? 'Yes' : 'No'}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

// `upload`: the registration form uploads new photos. `photoChoices`: the team picks from the listing's own (already published)
// photos instead (PR 5b), so nothing unreviewed reaches a hall.
export default function VenueSectionFields({ value, onChange, upload, photoChoices }: { value: VenueDraft; onChange: (v: VenueDraft) => void; upload?: (file: File) => Promise<string | null>; photoChoices?: string[] }) {
  const [uploading, setUploading] = useState<number | null>(null);
  const set = (patch: Partial<VenueDraft>) => onChange({ ...value, ...patch });
  const setSpace = (i: number, patch: Partial<SpaceDraft>) => set({ spaces: value.spaces.map((s, j) => (j === i ? { ...s, ...patch } : s)) });
  const setRoom = (i: number, patch: Partial<RoomDraft>) => set({ rooms: value.rooms.map((r, j) => (j === i ? { ...r, ...patch } : r)) });
  const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const named = value.spaces.filter((s) => s.name.trim());
  const pairs = named.flatMap((a, i) => named.slice(i + 1).map((b) => `${a.name.trim()} + ${b.name.trim()}`));

  async function addPhoto(i: number, file: File) {
    if (!upload) return;
    setUploading(i);
    try {
      const url = await upload(file);
      if (url) setSpace(i, { photos: [...value.spaces[i].photos, url] });
    } finally {
      setUploading(null);
    }
  }

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="venue-type" className={small}>Property type <span className="text-rose-500">*</span></label>
          <select id="venue-type" value={value.propertyType} onChange={(e) => set({ propertyType: e.target.value })} className={input}>
            <option value="">Choose…</option>
            {Object.entries(PROPERTY_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="venue-parking" className={small}>Parking (cars)</label>
          <input id="venue-parking" inputMode="numeric" value={value.parkingCars} onChange={(e) => set({ parkingCars: digits(e.target.value) })} className={input} />
        </div>
      </div>
      <fieldset>
        <legend className={small}>On site</legend>
        <div className="flex flex-wrap gap-1.5">
          {FACILITIES.map((f) => (
            <label key={f} className={chip(value.facilities.includes(f))}>
              <input type="checkbox" className="h-3.5 w-3.5 accent-amber-500" checked={value.facilities.includes(f)} onChange={() => set({ facilities: toggle(value.facilities, f) })} />
              {f}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <YesNo id="venue-power" label="Power backup" value={value.powerBackup} onChange={(v) => set({ powerBackup: v })} />
        <YesNo id="venue-alcohol" label="Alcohol allowed" value={value.alcoholAllowed} onChange={(v) => set({ alcoholAllowed: v })} />
        <YesNo id="venue-caterers" label="Outside caterers" value={value.outsideCaterers} onChange={(v) => set({ outsideCaterers: v })} />
        <YesNo id="venue-decorators" label="Outside decorators" value={value.outsideDecorators} onChange={(v) => set({ outsideDecorators: v })} />
      </div>

      <div>
        <h4 className="mb-2 text-sm font-semibold text-gray-900">Halls, lawns and other spaces <span className="text-rose-500">*</span></h4>
        <div className="space-y-3">
          {value.spaces.map((s, i) => (
            <div key={i} className="rounded-xl border border-gray-200 bg-gray-50 p-3">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-[2fr_1fr_auto]">
                <div>
                  <label htmlFor={`sp${i}-name`} className={small}>Name</label>
                  <input id={`sp${i}-name`} value={s.name} onChange={(e) => setSpace(i, { name: e.target.value })} placeholder="e.g. Royal Hall" className={input} />
                </div>
                <div>
                  <label htmlFor={`sp${i}-kind`} className={small}>Type</label>
                  <select id={`sp${i}-kind`} value={s.kind} onChange={(e) => setSpace(i, { kind: e.target.value })} className={input}>
                    {Object.entries(SPACE_KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </div>
                {value.spaces.length > 1 && (
                  <button type="button" aria-label={`Remove space ${i + 1}`} onClick={() => set({ spaces: value.spaces.filter((_, j) => j !== i) })} className="mt-5 inline-flex h-9 w-9 items-center justify-center rounded-lg text-gray-400 hover:bg-red-50 hover:text-red-600">
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                <div><label htmlFor={`sp${i}-seated`} className={small}>Seated guests</label><input id={`sp${i}-seated`} inputMode="numeric" value={s.seatedCapacity} onChange={(e) => setSpace(i, { seatedCapacity: digits(e.target.value) })} className={input} /></div>
                <div><label htmlFor={`sp${i}-floating`} className={small}>Floating guests</label><input id={`sp${i}-floating`} inputMode="numeric" value={s.floatingCapacity} onChange={(e) => setSpace(i, { floatingCapacity: digits(e.target.value) })} className={input} /></div>
                <div><label htmlFor={`sp${i}-area`} className={small}>Area (sq ft)</label><input id={`sp${i}-area`} inputMode="numeric" value={s.areaSqft} onChange={(e) => setSpace(i, { areaSqft: digits(e.target.value) })} className={input} /></div>
                <YesNo id={`sp${i}-indoor`} label="Indoor" value={s.indoor} onChange={(v) => setSpace(i, { indoor: v })} />
              </div>
              <label className="mt-2 inline-flex items-center gap-2 text-xs text-gray-700">
                <input type="checkbox" className="h-3.5 w-3.5 accent-amber-500" checked={s.airConditioned} onChange={(e) => setSpace(i, { airConditioned: e.target.checked })} /> Air-conditioned
              </label>
              <label htmlFor={`sp${i}-amen`} className={`${small} mt-2`}>Amenities <span className="font-normal text-gray-400">(comma separated)</span></label>
              <input id={`sp${i}-amen`} value={s.amenities} onChange={(e) => setSpace(i, { amenities: e.target.value })} placeholder="Stage, green room, LED wall" className={input} />
              <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-4">
                <div>
                  <label htmlFor={`sp${i}-ptype`} className={small}>Price <span className="font-normal text-gray-400">(optional)</span></label>
                  <select id={`sp${i}-ptype`} value={s.priceType} onChange={(e) => setSpace(i, { priceType: e.target.value, ...(e.target.value === 'ON_QUOTE' && { priceFrom: '', priceTo: '' }) })} className={input}>
                    <option value="">Not given</option>
                    {PRICE_TYPES.map((t) => <option key={t} value={t}>{PRICE_TYPE_LABEL[t]}</option>)}
                  </select>
                </div>
                {s.priceType && s.priceType !== 'ON_QUOTE' && (
                  <>
                    <div>
                      <label htmlFor={`sp${i}-unit`} className={small}>Per</label>
                      <select id={`sp${i}-unit`} value={s.priceUnit} onChange={(e) => setSpace(i, { priceUnit: e.target.value })} className={input}>
                        <option value="">Choose…</option>
                        {unitsFor('venue').map((u) => <option key={u} value={u}>{UNIT_LABEL[u]}</option>)}
                      </select>
                    </div>
                    <div><label htmlFor={`sp${i}-from`} className={small}>₹</label><input id={`sp${i}-from`} inputMode="numeric" value={s.priceFrom} onChange={(e) => setSpace(i, { priceFrom: digits(e.target.value) })} className={input} /></div>
                    {s.priceType === 'RANGE' && <div><label htmlFor={`sp${i}-to`} className={small}>Up to ₹</label><input id={`sp${i}-to`} inputMode="numeric" value={s.priceTo} onChange={(e) => setSpace(i, { priceTo: digits(e.target.value) })} className={input} /></div>}
                  </>
                )}
              </div>
              <p className={`${small} mt-2`}>Photos of this space <span className="font-normal text-gray-400">(up to {MAX_SPACE_PHOTOS})</span></p>
              <div className="flex flex-wrap gap-2">
                {s.photos.map((url, k) => (
                  <div key={url} className="relative h-16 w-20 overflow-hidden rounded-lg border border-gray-200">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img loading="lazy" decoding="async" src={url} alt={`${s.name || 'Space'} photo ${k + 1}`} className="h-full w-full object-cover" />
                    <button type="button" aria-label={`Remove photo ${k + 1}`} onClick={() => setSpace(i, { photos: s.photos.filter((u) => u !== url) })} className="absolute right-0.5 top-0.5 rounded-full bg-white/90 p-0.5 text-gray-600">
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                ))}
                {photoChoices && s.photos.length < MAX_SPACE_PHOTOS && photoChoices.filter((u) => !s.photos.includes(u)).map((url, k) => (
                  <button key={url} type="button" onClick={() => setSpace(i, { photos: [...s.photos, url] })} className="relative h-16 w-20 overflow-hidden rounded-lg border border-dashed border-gray-300 opacity-60 hover:opacity-100" aria-label={`Use listing photo ${k + 1} for this space`}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img loading="lazy" decoding="async" src={url} alt="" className="h-full w-full object-cover" />
                    <span className="absolute inset-x-0 bottom-0 bg-white/80 text-[10px] font-semibold text-gray-700">+ Use</span>
                  </button>
                ))}
                {upload && s.photos.length < MAX_SPACE_PHOTOS && (
                  <label className="flex h-16 w-20 cursor-pointer items-center justify-center rounded-lg border border-dashed border-gray-300 text-gray-400 hover:border-amber-400">
                    {uploading === i ? <Loader2 className="h-4 w-4 animate-spin" /> : <ImagePlus className="h-4 w-4" />}
                    <span className="sr-only">Add a photo of this space</span>
                    <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" disabled={uploading !== null} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void addPhoto(i, f); }} />
                  </label>
                )}
              </div>
            </div>
          ))}
        </div>
        {value.spaces.length < MAX_SPACES && (
          <button type="button" onClick={() => set({ spaces: [...value.spaces, emptySpace()] })} className="mt-2 inline-flex min-h-9 items-center gap-1 rounded-full border border-gray-300 px-3 text-xs font-semibold text-gray-700 hover:border-amber-400">
            <Plus className="h-3.5 w-3.5" /> Add a space
          </button>
        )}
      </div>

      <div>
        <h4 className="mb-1 text-sm font-semibold text-gray-900">Rooms <span className="font-normal text-gray-400">(if you have any)</span></h4>
        <p className="mb-2 text-xs text-gray-500">Hotel rooms anyone can book, rooms only for the wedding&apos;s guests, or both. Mark rooms you give free with a booking as complimentary.</p>
        <div className="space-y-3">
          {value.rooms.map((r, i) => (
            <div key={i} className="rounded-xl border border-gray-200 bg-gray-50 p-3">
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-[2fr_1fr_1fr_auto]">
                <div className="col-span-2 sm:col-span-1"><label htmlFor={`rm${i}-name`} className={small}>Room type</label><input id={`rm${i}-name`} value={r.name} onChange={(e) => setRoom(i, { name: e.target.value })} placeholder="e.g. Deluxe" className={input} /></div>
                <div><label htmlFor={`rm${i}-count`} className={small}>How many</label><input id={`rm${i}-count`} inputMode="numeric" value={r.count} onChange={(e) => setRoom(i, { count: digits(e.target.value) })} className={input} /></div>
                <div><label htmlFor={`rm${i}-guests`} className={small}>Guests each</label><input id={`rm${i}-guests`} inputMode="numeric" value={r.guestsPerRoom} onChange={(e) => setRoom(i, { guestsPerRoom: digits(e.target.value) })} className={input} /></div>
                <button type="button" aria-label={`Remove room type ${i + 1}`} onClick={() => set({ rooms: value.rooms.filter((_, j) => j !== i) })} className="mt-5 inline-flex h-9 w-9 items-center justify-center rounded-lg text-gray-400 hover:bg-red-50 hover:text-red-600">
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
              <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3">
                <div>
                  <label htmlFor={`rm${i}-aud`} className={small}>For</label>
                  <select id={`rm${i}-aud`} value={r.audience} onChange={(e) => setRoom(i, { audience: e.target.value })} className={input}>
                    {Object.entries(ROOM_AUDIENCE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </div>
                <div><label htmlFor={`rm${i}-price`} className={small}>Price per night (₹)</label><input id={`rm${i}-price`} inputMode="numeric" value={r.pricePerNight} onChange={(e) => setRoom(i, { pricePerNight: digits(e.target.value) })} className={input} /></div>
                <label className="mt-5 inline-flex items-center gap-2 text-xs text-gray-700">
                  <input type="checkbox" className="h-3.5 w-3.5 accent-amber-500" checked={r.airConditioned} onChange={(e) => setRoom(i, { airConditioned: e.target.checked })} /> AC
                </label>
              </div>
              <label className="mt-2 inline-flex items-center gap-2 text-xs text-gray-700">
                <input type="checkbox" className="h-3.5 w-3.5 accent-amber-500" checked={r.complimentary} onChange={(e) => setRoom(i, { complimentary: e.target.checked })} /> Complimentary with a wedding booking
              </label>
              {r.complimentary && (
                <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-[1fr_2fr]">
                  <div><label htmlFor={`rm${i}-ccount`} className={small}>How many free <span className="font-normal text-gray-400">(blank = all)</span></label><input id={`rm${i}-ccount`} inputMode="numeric" value={r.complimentaryCount} onChange={(e) => setRoom(i, { complimentaryCount: digits(e.target.value) })} className={input} /></div>
                  <div><label htmlFor={`rm${i}-ccond`} className={small}>Condition</label><input id={`rm${i}-ccond`} value={r.complimentaryCondition} onChange={(e) => setRoom(i, { complimentaryCondition: e.target.value })} placeholder="e.g. on the wedding day" className={input} /></div>
                </div>
              )}
            </div>
          ))}
        </div>
        {value.rooms.length < MAX_ROOM_TYPES && (
          <button type="button" onClick={() => set({ rooms: [...value.rooms, emptyRoom()] })} className="mt-2 inline-flex min-h-9 items-center gap-1 rounded-full border border-gray-300 px-3 text-xs font-semibold text-gray-700 hover:border-amber-400">
            <Plus className="h-3.5 w-3.5" /> Add a room type
          </button>
        )}
      </div>

      <div>
        <h4 className="mb-1 text-sm font-semibold text-gray-900">Weddings on the same day</h4>
        <p className="mb-2 text-xs text-gray-500">What you can run on one day. Couples see this as a description; your calendar decides what is free.</p>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="venue-sameday" className={small}>Separate weddings on one day</label>
            <select id="venue-sameday" value={value.sameDayWeddings} onChange={(e) => set({ sameDayWeddings: e.target.value })} className={input}>
              <option value="">Not given</option>
              {Object.entries(SAME_DAY).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </div>
          <fieldset>
            <legend className={small}>Shifts</legend>
            <div className="flex flex-wrap gap-1.5">
              {Object.entries(SHIFTS).map(([k, v]) => (
                <label key={k} className={chip(value.sameDayShifts.includes(k))}>
                  <input type="checkbox" className="h-3.5 w-3.5 accent-amber-500" checked={value.sameDayShifts.includes(k)} onChange={() => set({ sameDayShifts: toggle(value.sameDayShifts, k) })} />
                  {v}
                </label>
              ))}
            </div>
          </fieldset>
        </div>
        {pairs.length > 0 && (
          <fieldset className="mt-3">
            <legend className={small}>Spaces that can run at the same time</legend>
            <div className="flex flex-wrap gap-1.5">
              {pairs.map((p) => (
                <label key={p} className={chip(value.concurrent.includes(p))}>
                  <input type="checkbox" className="h-3.5 w-3.5 accent-amber-500" checked={value.concurrent.includes(p)} onChange={() => set({ concurrent: toggle(value.concurrent, p) })} />
                  {p}
                </label>
              ))}
            </div>
          </fieldset>
        )}
        <label htmlFor="venue-restrictions" className={`${small} mt-3`}>Restrictions <span className="font-normal text-gray-400">(optional)</span></label>
        <textarea id="venue-restrictions" rows={2} value={value.restrictions} onChange={(e) => set({ restrictions: e.target.value })} placeholder="e.g. music until 10 pm" className={input} />
      </div>
    </div>
  );
}
