// The tool for venues already listed before structured halls and rooms (vendor registration plan, PR 5b). Pure.
//
// It PROPOSES halls and rooms from the listing's old feature lines; nothing is saved until the team confirms them in the app. A
// proposal never invents a number: capacities come only from "X Capacity: N Seated / M Max" lines (else the listing's guest
// capacity as floating capacity, else blank for the team to fill), rooms only from a line that counts them, and a price is never
// proposed. Existing Venue OS halls come first, under their own names, so confirming matches them instead of adding new ones.

import { venueRooms } from '@/lib/listing/venueView';
import type { VenueInput } from './property';

const CAPACITY = /^(.+?)\s+capacity\s*:\s*([\d,]+)\s*seated\s*\/\s*([\d,]+)\s*max/i;
const SPACE_WORD = /\b(hall|lawn|banquet|garden|terrace|rooftop|courtyard)\b/i;
const kindOf = (name: string) =>
  /\blawn|garden\b/i.test(name) ? 'LAWN' : /\brooftop|terrace\b/i.test(name) ? 'ROOFTOP' : /\bpool/i.test(name) ? 'POOLSIDE' : /\bcourtyard|open\b/i.test(name) ? 'OPEN_AREA' : 'HALL';
const num = (s: string) => Number(s.replace(/,/g, ''));
const title = (s: string) => s.trim().replace(/\s+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

export interface ProposalSource {
  features: string[];
  guestCapacity: number | null;
  halls: { name: string; capacity: number | null; active: boolean }[]; // the business's existing Venue OS halls
}

export function proposeVenue(src: ProposalSource): VenueInput & { notes: string[] } {
  const notes: string[] = [];
  const fromLines = src.features
    .map((f) => CAPACITY.exec(f.trim()))
    .filter((m): m is RegExpExecArray => m !== null)
    .map((m) => ({ name: title(m[1]), seated: num(m[2]), floating: num(m[3]) }));
  const fromWords = fromLines.length
    ? []
    : src.features.filter((f) => SPACE_WORD.test(f) && !/\d/.test(f) && !/\+/.test(f)).slice(0, 4).map((f) => ({ name: title(f), seated: null as number | null, floating: null as number | null }));
  const texts = [...fromLines, ...fromWords];

  // Existing halls first (their own names), each filled from a matching text line when there is one.
  const key = (s: string) => s.trim().toLowerCase();
  const used = new Set<string>();
  const spaces: NonNullable<VenueInput['spaces']>[number][] = [];
  for (const h of src.halls.filter((x) => x.active)) {
    const t = texts.find((x) => key(x.name) === key(h.name));
    if (t) used.add(key(t.name));
    spaces.push({ name: h.name, kind: kindOf(h.name), seatedCapacity: t?.seated ?? null, floatingCapacity: t?.floating ?? h.capacity ?? null });
  }
  for (const t of texts) {
    if (used.has(key(t.name)) || spaces.some((s) => key(s.name ?? '') === key(t.name))) continue;
    spaces.push({ name: t.name, kind: kindOf(t.name), seatedCapacity: t.seated, floatingCapacity: t.floating });
  }
  if (spaces.length === 0) {
    spaces.push({ name: 'Main hall', kind: 'HALL', seatedCapacity: null, floatingCapacity: src.guestCapacity });
    notes.push('No hall was named in the listing: one "Main hall" is proposed. Please rename it.');
  } else if (!fromLines.length && src.guestCapacity) {
    for (const s of spaces) if (s.seatedCapacity == null && s.floatingCapacity == null && spaces.length === 1) s.floatingCapacity = src.guestCapacity;
  }
  if (spaces.some((s) => s.seatedCapacity == null && s.floatingCapacity == null)) notes.push('Some spaces have no capacity in the listing: please add it.');

  const count = venueRooms(src.features);
  const roomLine = src.features.find((f) => !/changing/i.test(f) && /\brooms?\b/i.test(f) && /\d/.test(f)) ?? '';
  const complimentary = /complimentary|free/i.test(roomLine);
  const rooms = count
    ? [{ name: complimentary ? 'Guest rooms' : 'Rooms', count, audience: complimentary ? 'WEDDING_GUESTS' : 'ANYONE', complimentary }]
    : [];
  if (count) notes.push(`Rooms read from "${roomLine.trim()}": please check who they are for${complimentary ? '' : ' and add the price per night'}.`);

  return { property: { propertyType: null }, spaces, rooms, sameDay: {}, notes };
}
