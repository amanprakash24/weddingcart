// A vendor's proposed change to their live listing (vendor registration plan, PR 8). Pure: the vendor's screen, the API, the
// service and the tests share it.
//
// Reviewed changes (customers would read them) — these are what an update request carries: the listing's name, about, address
// and city; each category's price, packages and details; the venue's property, its halls' public names and figures, its rooms
// and same-day capacity. Name, mobile, categories and photos are not in it: photos go through the existing photo queue, and
// categories are changed by the team. Nothing here writes anything; the service applies it only when a team member approves.

import { checkMapLink } from '@/lib/location/mapLink';
import { checkAreaChoice } from '@/lib/areas/areas';
import { checkPackages, checkPricing, priceLine, type CategoryPackage, type PackageInput, type Pricing, type PricingInput } from '@/lib/vendorCategories/pricing';
import { checkAnswers, type Answers } from '@/lib/vendorCategories/questions';
import { capacityLine, checkVenue, type Venue, type VenueInput } from '@/lib/venue/property';

export interface UpdateInput {
  profile?: { name?: unknown; description?: unknown; address?: unknown; city?: unknown; mapLink?: unknown; areaId?: unknown; areaSuggestion?: unknown } | null;
  categories?: Record<string, { pricing?: PricingInput | null; packages?: (PackageInput & { id?: string | null })[] | null; answers?: unknown } | null> | null;
  venue?: VenueInput | null;
  note?: unknown; // the vendor's note to the team
}

export interface ProposedCategory {
  pricing: Pricing;
  packages: (CategoryPackage & { id: string | null })[];
  answers: Answers | null;
}

export interface Proposed {
  // area (10 Dec 2026): one picked from the list (id; its name is filled in by the service for the review page), a typed name not in
  // the list (id null; matched or made a suggestion on approval), or { id: null, name: '' } to take the area off.
  profile?: { name?: string; description?: string; address?: string; city?: string; mapLink?: string; area?: ProposedArea };
  categories?: Record<string, ProposedCategory>; // keyed by the listing's category ROW id (vendor_categories.id)
  venue?: Venue;
  note?: string;
}

export type ProposedArea = { id: string | null; name: string };

type Row = { id: string; slug: string; name: string; packageIds: string[] };
type Result<T> = { ok: true; value: T } | { ok: false; error: string };

const LIMITS = { name: [2, 120], description: [0, 3000], address: [0, 300], city: [2, 60] } as const;
const clean = (v: unknown) => (typeof v === 'string' ? v.replace(/[ \t]+/g, ' ').trim() : undefined);

export function checkUpdate(input: UpdateInput | null | undefined, rows: readonly Row[], hasVenue: boolean, isOwnImage: (url: string) => boolean): Result<Proposed> {
  if (!input || typeof input !== 'object') return { ok: false, error: 'Nothing to send.' };
  const out: Proposed = {};

  if (input.profile) {
    const profile: NonNullable<Proposed['profile']> = {};
    for (const key of ['name', 'description', 'address', 'city'] as const) {
      const v = clean(input.profile[key]);
      if (v === undefined) continue;
      const [min, max] = LIMITS[key];
      if (v.length < min || v.length > max) return { ok: false, error: key === 'name' ? 'Please keep the name between 2 and 120 characters.' : `Please check the ${key} (up to ${max} characters).` };
      profile[key] = v;
    }
    // The listing's own Google Maps link (9 Dec 2026): a Google Maps address, or "" to remove it.
    if (input.profile.mapLink !== undefined) {
      const link = checkMapLink(input.profile.mapLink);
      if (!link.ok) return link;
      profile.mapLink = link.value;
    }
    if (input.profile.areaId !== undefined || input.profile.areaSuggestion !== undefined) {
      const area = checkAreaChoice({ areaId: input.profile.areaId, areaSuggestion: input.profile.areaSuggestion });
      if (!area.ok) return area;
      profile.area = { id: area.value.areaId, name: area.value.suggestion };
    }
    if (Object.keys(profile).length) out.profile = profile;
  }

  if (input.categories && typeof input.categories === 'object') {
    const cats: Record<string, ProposedCategory> = {};
    for (const [rowId, block] of Object.entries(input.categories)) {
      const row = rows.find((r) => r.id === rowId);
      if (!row) return { ok: false, error: 'A price was sent for a category this listing does not have.' };
      if (!block?.pricing) return { ok: false, error: `Please add your price for ${row.name}.` };
      const pricing = checkPricing(row.slug, row.name, block.pricing);
      if (!pricing.ok) return pricing;
      const given = (block.packages ?? []).filter((p) => p && (p.name ?? '').trim());
      const packages = checkPackages(row.slug, row.name, given, isOwnImage);
      if (!packages.ok) return packages;
      // A package id must be one of THIS category's packages; anything else is a new package.
      const ids = given.map((p) => (p.id && row.packageIds.includes(p.id) ? p.id : null));
      const answers = checkAnswers(row.slug, row.name, block.answers);
      if (!answers.ok) return answers;
      cats[rowId] = { pricing: pricing.value, packages: packages.value.map((p, i) => ({ ...p, id: ids[i] ?? null })), answers: answers.value };
    }
    if (Object.keys(cats).length) out.categories = cats;
  }

  if (input.venue) {
    if (!hasVenue) return { ok: false, error: 'This listing is not a venue.' };
    const v = checkVenue(input.venue, isOwnImage);
    if (!v.ok) return v;
    out.venue = v.value;
  }

  const note = clean(input.note);
  if (note && note.length > 500) return { ok: false, error: 'Please keep the note under 500 characters.' };
  if (note) out.note = note;
  if (!out.profile && !out.categories && !out.venue) return { ok: false, error: 'Nothing was changed.' };
  return { ok: true, value: out };
}

// What a team member reads on the review page: only what differs from the live listing, one line each.
export interface Current {
  profile: { name: string; description: string; address: string; city: string; mapLink?: string; area?: ProposedArea };
  categories: { id: string; name: string; pricing: Parameters<typeof priceLine>[0]; packages: { id: string; name: string; price: number }[]; answers: unknown }[];
  spaces: { id: string; publicName: string | null; seatedCapacity: number | null; floatingCapacity: number | null; showPublicly: boolean }[];
  rooms: { name: string; count: number; active: boolean }[];
  // The listing's property and same-day answers now (the vendor's columns), to say only what differs.
  property?: Record<string, unknown>;
  sameDay?: Record<string, unknown>;
}

const same = (a: Record<string, unknown> | undefined, b: Record<string, unknown> | undefined, keys: string[]) =>
  keys.every((k) => JSON.stringify(a?.[k] ?? null) === JSON.stringify(b?.[k] ?? null));

const short = (s: string) => (s.length > 60 ? `${s.slice(0, 57)}…` : s);

export function changesOf(p: Proposed, cur: Current): string[] {
  const lines: string[] = [];
  for (const [k, v] of Object.entries(p.profile ?? {}) as [keyof Current['profile'], string][]) {
    if (k === 'area') {
      const to = p.profile?.area;
      const now = cur.profile.area;
      if (!to || (to.id ? to.id === now?.id : !to.name && !now?.id && !now?.name)) continue;
      if (!to.id && to.name && now?.name && to.name.toLowerCase() === now.name.toLowerCase()) continue;
      const after = to.id ? to.name || 'another area' : to.name ? `${to.name} (typed: not in the list yet)` : '—';
      lines.push(`Area: “${now?.name || '—'}” → “${after}”`);
      continue;
    }
    if (v === (cur.profile[k] ?? '')) continue;
    if (k === 'mapLink') lines.push(v ? 'Google Maps link: set to a new link' : 'Google Maps link: removed');
    else lines.push(k === 'description' ? 'About: rewritten' : `${k[0].toUpperCase()}${k.slice(1)}: “${short(cur.profile[k] || '—')}” → “${short(v)}”`);
  }
  for (const [rowId, c] of Object.entries(p.categories ?? {})) {
    const now = cur.categories.find((x) => x.id === rowId);
    const name = now?.name ?? 'Category';
    const before = priceLine(now?.pricing) ?? 'no price';
    const after = priceLine(c.pricing) ?? 'no price';
    if (before !== after) lines.push(`${name} price: ${before} → ${after}`);
    const added = c.packages.filter((x) => !x.id).map((x) => x.name);
    const removed = (now?.packages ?? []).filter((x) => !c.packages.some((y) => y.id === x.id)).map((x) => x.name);
    const changed = c.packages.filter((x) => x.id && (now?.packages ?? []).some((y) => y.id === x.id && (y.name !== x.name || y.price !== x.price))).map((x) => x.name);
    if (added.length) lines.push(`${name} packages added: ${added.join(', ')}`);
    if (removed.length) lines.push(`${name} packages removed: ${removed.join(', ')}`);
    if (changed.length) lines.push(`${name} packages changed: ${changed.join(', ')}`);
    if (JSON.stringify(c.answers ?? null) !== JSON.stringify(now?.answers ?? null)) lines.push(`${name} details changed`);
  }
  if (p.venue) {
    for (const s of p.venue.spaces) {
      const now = s.id ? cur.spaces.find((x) => x.id === s.id) : cur.spaces.find((x) => (x.publicName ?? '').toLowerCase() === s.name.toLowerCase());
      if (!now) lines.push(`New space on the page: ${s.name}${capacityLine(s) ? ` (${capacityLine(s)})` : ''}`);
      else {
        if ((now.publicName ?? '') !== s.name) lines.push(`Public hall name: “${now.publicName ?? '—'}” → “${s.name}”`);
        if (capacityLine(now) !== capacityLine(s)) lines.push(`${s.name} capacity: ${capacityLine(now) ?? '—'} → ${capacityLine(s) ?? '—'}`);
      }
    }
    const kept = new Set(p.venue.spaces.map((s) => s.id).filter(Boolean));
    for (const s of cur.spaces.filter((x) => x.showPublicly && !kept.has(x.id) && !p.venue!.spaces.some((y) => y.name.toLowerCase() === (x.publicName ?? '').toLowerCase()))) {
      lines.push(`Space taken off the page: ${s.publicName ?? 'a hall'}`);
    }
    for (const r of p.venue.rooms) {
      const now = cur.rooms.find((x) => x.name.toLowerCase() === r.name.toLowerCase() && x.active);
      if (!now) lines.push(`New room type: ${r.name} (${r.count})`);
      else if (now.count !== r.count) lines.push(`${r.name}: ${now.count} → ${r.count} rooms`);
    }
    for (const r of cur.rooms.filter((x) => x.active && !p.venue!.rooms.some((y) => y.name.toLowerCase() === x.name.toLowerCase()))) lines.push(`Room type removed: ${r.name}`);
    const propKeys = ['propertyType', 'facilities', 'parkingCars', 'powerBackup', 'alcoholAllowed', 'outsideCaterers', 'outsideDecorators'];
    if (!same(p.venue.property as unknown as Record<string, unknown>, cur.property, propKeys)) lines.push('Property details changed (type, facilities, parking or rules)');
    if (!same(p.venue.sameDay as unknown as Record<string, unknown>, cur.sameDay, ['weddings', 'shifts', 'concurrent', 'combinable', 'restrictions'])) lines.push('Same-day wedding details changed');
  }
  return lines;
}
