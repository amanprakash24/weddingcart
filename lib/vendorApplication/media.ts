// The review of what a registration uploaded, one photo / video at a time (vendor registration plan, PR 2, 8 Dec 2026). Pure, so
// the API, the service, the admin screen and the tests share one answer.
//
// - Each photo and the video is approved or rejected on its own; a rejection needs a reason. "Approve all" approves what is still
//   waiting (it never overturns a rejection).
// - The cover is one approved photo. Rejecting the cover moves it to the next approved photo.
// - Approving the application is refused while a photo or the video is still waiting, and when no photo is approved: a listing
//   is never published with a stock picture. It then publishes the approved photos only (cover first) and the video only if
//   approved. Menu cards are for the team and are never published, so they never hold anything up.
// - Photos are decided while the application is under review (New, On hold, Info requested, Rejected). Once it is approved the
//   listing exists and its photos are changed on the Vendors screen; archived applications are read-only.

import type { ApplicationMediaKind, ApplicationStatus, MediaReviewStatus } from '@/generated/prisma/enums';
import { REASON_LIMITS } from '@/lib/vendorApplication/status';

export interface MediaItem {
  id: string;
  kind: ApplicationMediaKind;
  url: string;
  position: number;
  status: MediaReviewStatus;
  isCover: boolean;
}

export type MediaAction =
  | { action: 'approve'; mediaId: string }
  | { action: 'reject'; mediaId: string; reason: string }
  | { action: 'cover'; mediaId: string }
  | { action: 'approve_all' };

export const RECOMMENDED_PHOTOS = 3; // decision 4: 3 photos required on the form

const REVIEWABLE: readonly ApplicationStatus[] = ['NEW', 'ON_HOLD', 'INFO_NEEDED', 'REJECTED'];
export const canReviewMedia = (status: ApplicationStatus) => REVIEWABLE.includes(status);

const published = (m: MediaItem) => m.kind === 'PHOTO' || m.kind === 'VIDEO';
const byPosition = (a: MediaItem, b: MediaItem) => a.position - b.position || a.id.localeCompare(b.id);

export const KIND_LABEL: Record<ApplicationMediaKind, string> = { PHOTO: 'Photo', MENU: 'Menu card', VIDEO: 'Video' };

// "Photo 2", "Video", "Menu card 1" — how history and messages name one item (numbered within its kind, in upload order).
export function mediaName(item: MediaItem, all: readonly MediaItem[]): string {
  if (item.kind === 'VIDEO') return 'Video';
  const n = all.filter((m) => m.kind === item.kind).sort(byPosition).findIndex((m) => m.id === item.id) + 1;
  return `${KIND_LABEL[item.kind]} ${n}`;
}

export type MediaCheck =
  | { ok: true; summary: string; reason: string | null; targets: string[] }
  | { ok: false; error: string };

// Whether one action may be done now, and what it changes (targets) and how history names it (summary).
export function checkMediaAction(status: ApplicationStatus, media: readonly MediaItem[], input: MediaAction): MediaCheck {
  if (!canReviewMedia(status)) {
    return {
      ok: false,
      error: status === 'ARCHIVED' ? 'This application is archived. Its photos cannot be changed.' : 'This application is approved. Change the listing’s photos from the Vendors screen.',
    };
  }
  if (input.action === 'approve_all') {
    const waiting = media.filter((m) => published(m) && m.status === 'PENDING');
    if (waiting.length === 0) return { ok: false, error: 'Nothing is waiting for a decision.' };
    const photos = waiting.filter((m) => m.kind === 'PHOTO').length;
    const video = waiting.some((m) => m.kind === 'VIDEO');
    const parts = [photos ? `${photos} photo${photos === 1 ? '' : 's'}` : '', video ? 'the video' : ''].filter(Boolean);
    return { ok: true, summary: `Approved ${parts.join(' and ')}`, reason: null, targets: waiting.map((m) => m.id) };
  }
  const item = media.find((m) => m.id === input.mediaId);
  if (!item) return { ok: false, error: 'That photo is not part of this application.' };
  if (item.kind === 'MENU') return { ok: false, error: 'Menu cards are for the team only and are never shown on the listing.' };
  const name = mediaName(item, media);
  if (input.action === 'approve') {
    if (item.status === 'APPROVED') return { ok: false, error: `${name} is already approved.` };
    return { ok: true, summary: `${name} approved`, reason: null, targets: [item.id] };
  }
  if (input.action === 'reject') {
    const reason = (input.reason ?? '').trim();
    if (reason.length < REASON_LIMITS.min) return { ok: false, error: `Please give a reason for rejecting ${name.toLowerCase()}.` };
    if (reason.length > REASON_LIMITS.max) return { ok: false, error: `Please keep the reason under ${REASON_LIMITS.max} characters.` };
    if (item.status === 'REJECTED') return { ok: false, error: `${name} is already rejected.` };
    return { ok: true, summary: `${name} rejected`, reason, targets: [item.id] };
  }
  // cover
  if (item.kind !== 'PHOTO') return { ok: false, error: 'Only a photo can be the cover.' };
  if (item.status !== 'APPROVED') return { ok: false, error: 'Approve the photo before making it the cover.' };
  if (item.isCover) return { ok: false, error: `${name} is already the cover.` };
  return { ok: true, summary: `${name} set as cover`, reason: null, targets: [item.id] };
}

// The cover after a change: the chosen one if it is still an approved photo, else the first approved photo, else none.
export function coverAfter(media: readonly MediaItem[]): string | null {
  const approved = media.filter((m) => m.kind === 'PHOTO' && m.status === 'APPROVED').sort(byPosition);
  return (approved.find((m) => m.isCover) ?? approved[0])?.id ?? null;
}

// Why the application cannot be approved yet, or null.
export function approvalBlocker(media: readonly MediaItem[]): string | null {
  const waiting = media.filter((m) => published(m) && m.status === 'PENDING');
  if (waiting.length) {
    return `Decide every photo${waiting.some((m) => m.kind === 'VIDEO') ? ' and the video' : ''} first: ${waiting.length} still waiting. “Approve all” approves them in one step.`;
  }
  if (!media.some((m) => m.kind === 'PHOTO' && m.status === 'APPROVED')) return 'Approve at least one photo: a listing needs one.';
  return null;
}

// What the listing is published with: approved photos, the cover first, then upload order; the video only if approved.
export function listingMedia(media: readonly MediaItem[]): { image: string; images: string[]; video: string | null } {
  const photos = media.filter((m) => m.kind === 'PHOTO' && m.status === 'APPROVED').sort(byPosition);
  const coverId = coverAfter(media);
  const ordered = [...photos.filter((m) => m.id === coverId), ...photos.filter((m) => m.id !== coverId)].map((m) => m.url);
  const video = media.find((m) => m.kind === 'VIDEO' && m.status === 'APPROVED')?.url ?? null;
  return { image: ordered[0] ?? '', images: ordered, video };
}

// The rows a new registration starts with: photos in upload order (a separate cover first, each once), menu cards, the video.
export function mediaFromSubmission(input: { coverImage?: string; portfolioImages?: string[]; foodMenuImages?: string[]; tourVideo?: string }) {
  const clean = (list: (string | undefined)[]) => [...new Set(list.map((u) => (u ?? '').trim()).filter(Boolean))];
  const photos = clean([input.coverImage, ...(input.portfolioImages ?? [])]);
  const menus = clean(input.foodMenuImages ?? []);
  const video = (input.tourVideo ?? '').trim();
  return [
    ...photos.map((url, i) => ({ kind: 'PHOTO' as const, url, position: i + 1 })),
    ...menus.map((url, i) => ({ kind: 'MENU' as const, url, position: i + 1 })),
    ...(video ? [{ kind: 'VIDEO' as const, url: video, position: 0 }] : []),
  ];
}
