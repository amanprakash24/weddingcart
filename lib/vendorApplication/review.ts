// The team's review of one registration (vendor registration plan, PR 7). Pure: the review page, the API and the tests share it.
//
// Each section is marked:
//   COMPLETE — nothing to do;
//   MISSING  — the vendor must add something before the listing can go live (it goes into the suggested message);
//   CHECK    — the team must look (photos waiting for a decision, a short description, fewer photos than recommended).
// Optional things left empty (Instagram, website, a category's questions, packages) never count as missing.

import { blockFor } from '@/lib/vendorCategories/blocks';
import { completeness } from '@/lib/vendorCategories/questions';
import { VENUE_SLUG } from '@/lib/vendorCategories/blocks';

export type Mark = 'COMPLETE' | 'MISSING' | 'CHECK';

export interface ReviewSection {
  key: 'business' | 'categories' | 'venue' | 'photos';
  title: string;
  mark: Mark;
  missing: string[]; // for the vendor: named in the suggested message
  check: string[]; // for the team
  notes: string[]; // shown, never counted (optional answers not given …)
}

export interface ReviewInput {
  businessName: string;
  ownerName: string;
  ownerPhone: string;
  city: string;
  address?: string; // full address and own Google Maps link (9 Dec 2026)
  mapLink?: string;
  description: string;
  categories: { id: string; slug: string; name: string }[]; // main first
  categoryBlocks: unknown;
  media: { kind: string; status: string }[];
}

export const REQUIRED_PHOTOS = 3; // decision 4
export const RECOMMENDED_PHOTOS = 8;
export const SHORT_DESCRIPTION = 80;

const markOf = (missing: string[], check: string[]): Mark => (missing.length ? 'MISSING' : check.length ? 'CHECK' : 'COMPLETE');
const section = (key: ReviewSection['key'], title: string, missing: string[], check: string[], notes: string[] = []): ReviewSection => ({ key, title, mark: markOf(missing, check), missing, check, notes });

export function reviewSections(app: ReviewInput): ReviewSection[] {
  const out: ReviewSection[] = [];

  const bMissing: string[] = [];
  const bCheck: string[] = [];
  if (!app.businessName.trim()) bMissing.push('your business name');
  if (!app.ownerName.trim()) bMissing.push("the owner's name");
  if (!/^[6-9]\d{9}$/.test(app.ownerPhone.replace(/\D/g, '').slice(-10))) bCheck.push('The mobile number does not look like an Indian mobile number.');
  if (!app.city.trim()) bMissing.push('your city');
  // A venue's page shows its address and map (9 Dec 2026); without its own map link the map is found by name and address.
  if (app.categories[0]?.slug === 'venue') {
    if (!(app.address ?? '').trim()) bMissing.push('the full address');
    else if (!(app.mapLink ?? '').trim()) bCheck.push('No Google Maps link: the map on the page is found from the name and address.');
  }
  const about = app.description.trim();
  if (!about) bMissing.push('a few lines about your business');
  else if (about.length < SHORT_DESCRIPTION) bCheck.push(`The description is short (${about.length} characters).`);
  out.push(section('business', 'Business details', bMissing, bCheck));

  const cMissing: string[] = [];
  const cNotes: string[] = [];
  for (const c of app.categories) {
    const block = blockFor(app.categoryBlocks, c.id);
    if (!block) {
      cMissing.push(`your price for ${c.name}`);
      continue;
    }
    const q = completeness(c.slug, block.answers);
    if (q.total && q.answered < q.total) cNotes.push(`${c.name}: ${q.answered} of ${q.total} optional details given.`);
  }
  out.push(section('categories', 'Categories and prices', cMissing, [], cNotes));

  const venue = app.categories.find((c) => c.slug === VENUE_SLUG);
  if (venue) {
    const vMissing: string[] = [];
    const v = blockFor(app.categoryBlocks, venue.id)?.venue;
    if (!v) vMissing.push('your halls, lawns and rooms');
    else {
      if (!v.property?.propertyType) vMissing.push('the type of property (banquet, hotel, lawn …)');
      for (const s of v.spaces ?? []) if (s.seatedCapacity == null && s.floatingCapacity == null) vMissing.push(`the guest capacity of ${s.name}`);
    }
    out.push(section('venue', 'Property, halls and rooms', vMissing, []));
  }

  const photos = app.media.filter((m) => m.kind === 'PHOTO' && m.status !== 'REJECTED');
  const waiting = app.media.filter((m) => m.status === 'PENDING').length;
  const pMissing: string[] = [];
  const pCheck: string[] = [];
  if (photos.length < REQUIRED_PHOTOS) pMissing.push(`at least ${REQUIRED_PHOTOS} photos of your work${photos.length ? ` (${photos.length} usable so far)` : ''}`);
  else if (photos.length < RECOMMENDED_PHOTOS) pCheck.push(`${photos.length} photos; ${RECOMMENDED_PHOTOS} or more are recommended.`);
  if (waiting) pCheck.push(`${waiting} item${waiting === 1 ? '' : 's'} waiting for your decision.`);
  out.push(section('photos', 'Photos and video', pMissing, pCheck));

  return out;
}

export const readyToApprove = (sections: readonly ReviewSection[]) => sections.every((s) => s.mark !== 'MISSING');

// The message the team can send with "Request info" — names only what the vendor must add. Editable before sending.
export function suggestedMessage(app: { ownerName: string; businessName: string }, sections: readonly ReviewSection[]): string {
  const missing = sections.flatMap((s) => s.missing);
  const who = app.ownerName.trim().split(/\s+/)[0] || 'there';
  if (missing.length === 0) return `Namaste ${who}, thank you for registering ${app.businessName.trim()} with Shaadi Shopping. Your listing looks complete; we will let you know once it is live.`;
  const list = missing.map((m) => `• ${m.charAt(0).toUpperCase()}${m.slice(1)}`).join('\n');
  return `Namaste ${who}, thank you for registering ${app.businessName.trim()} with Shaadi Shopping. To publish your listing we still need:\n${list}\nPlease add them using the link below.`.slice(0, 1000);
}
