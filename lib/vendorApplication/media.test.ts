/// <reference types="bun-types" />
import { describe, expect, test } from 'bun:test';
import { approvalBlocker, canReviewMedia, checkMediaAction, coverAfter, listingMedia, mediaFromSubmission, mediaName, type MediaItem } from './media';

const photo = (id: string, position: number, status: MediaItem['status'] = 'PENDING', isCover = false): MediaItem => ({ id, kind: 'PHOTO', url: `u-${id}`, position, status, isCover });
const video = (status: MediaItem['status'] = 'PENDING'): MediaItem => ({ id: 'v', kind: 'VIDEO', url: 'u-v', position: 0, status, isCover: false });
const menu = (id: string, position: number): MediaItem => ({ id, kind: 'MENU', url: `u-${id}`, position, status: 'PENDING', isCover: false });

describe('which applications may have their photos decided', () => {
  test('under review: New, On hold, Info requested, Rejected; never Approved or Archived', () => {
    expect(['NEW', 'ON_HOLD', 'INFO_NEEDED', 'REJECTED'].every((s) => canReviewMedia(s as never))).toBe(true);
    expect(canReviewMedia('APPROVED')).toBe(false);
    expect(canReviewMedia('ARCHIVED')).toBe(false);
    const r = checkMediaAction('APPROVED', [photo('a', 1)], { action: 'approve', mediaId: 'a' });
    expect(r.ok ? '' : r.error).toContain('Vendors screen');
  });
});

describe('one photo at a time', () => {
  const media = [photo('a', 1), photo('b', 2, 'APPROVED', true), video(), menu('m', 1)];

  test('names count within their kind, in upload order', () => {
    expect(mediaName(media[1], media)).toBe('Photo 2');
    expect(mediaName(media[2], media)).toBe('Video');
    expect(mediaName(media[3], media)).toBe('Menu card 1');
  });

  test('a rejection needs a reason', () => {
    const r = checkMediaAction('NEW', media, { action: 'reject', mediaId: 'a', reason: ' ' });
    expect(r.ok).toBe(false);
    const ok = checkMediaAction('NEW', media, { action: 'reject', mediaId: 'a', reason: 'Not this venue' });
    expect(ok).toEqual({ ok: true, summary: 'Photo 1 rejected', reason: 'Not this venue', targets: ['a'] });
  });

  test('approving twice, menu cards, a photo of another application and an unapproved cover are refused', () => {
    expect(checkMediaAction('NEW', media, { action: 'approve', mediaId: 'b' }).ok).toBe(false);
    expect(checkMediaAction('NEW', media, { action: 'approve', mediaId: 'm' }).ok).toBe(false);
    expect(checkMediaAction('NEW', media, { action: 'approve', mediaId: 'elsewhere' }).ok).toBe(false);
    expect(checkMediaAction('NEW', media, { action: 'cover', mediaId: 'a' }).ok).toBe(false);
    expect(checkMediaAction('NEW', media, { action: 'cover', mediaId: 'v' }).ok).toBe(false);
  });

  test('Approve all approves only what is waiting: never a rejected photo, never a menu card', () => {
    const r = checkMediaAction('NEW', [...media, photo('c', 3, 'REJECTED')], { action: 'approve_all' });
    expect(r).toEqual({ ok: true, summary: 'Approved 1 photo and the video', reason: null, targets: ['a', 'v'] });
    expect(checkMediaAction('NEW', [photo('b', 1, 'APPROVED')], { action: 'approve_all' }).ok).toBe(false);
  });
});

describe('the cover', () => {
  test('stays on the chosen approved photo; moves to the first approved one when it is rejected; none when nothing is approved', () => {
    expect(coverAfter([photo('a', 1, 'APPROVED'), photo('b', 2, 'APPROVED', true)])).toBe('b');
    expect(coverAfter([photo('a', 1, 'APPROVED'), photo('b', 2, 'REJECTED', true)])).toBe('a');
    expect(coverAfter([photo('a', 1, 'REJECTED')])).toBeNull();
  });
});

describe('approving the application', () => {
  test('waits for every photo and the video, and needs one approved photo; menu cards never hold it up', () => {
    expect(approvalBlocker([photo('a', 1, 'APPROVED'), video()])).toContain('and the video');
    expect(approvalBlocker([photo('a', 1, 'REJECTED')])).toContain('at least one photo');
    expect(approvalBlocker([])).toContain('at least one photo');
    expect(approvalBlocker([photo('a', 1, 'APPROVED'), video('REJECTED'), menu('m', 1)])).toBeNull();
  });

  test('publishes approved photos only, the cover first, and an approved video', () => {
    expect(listingMedia([photo('a', 1, 'APPROVED'), photo('b', 2, 'REJECTED'), photo('c', 3, 'APPROVED', true), video('APPROVED'), menu('m', 1)])).toEqual({
      image: 'u-c',
      images: ['u-c', 'u-a'],
      video: 'u-v',
    });
    expect(listingMedia([photo('a', 1, 'APPROVED'), video('REJECTED')]).video).toBeNull();
  });
});

describe('a new registration', () => {
  test('starts with one waiting row per photo (each once, a separate cover first), menu card and the video', () => {
    expect(mediaFromSubmission({ coverImage: 'x', portfolioImages: ['a', 'x', ' a ', ''], foodMenuImages: ['m'], tourVideo: 'v' })).toEqual([
      { kind: 'PHOTO', url: 'x', position: 1 },
      { kind: 'PHOTO', url: 'a', position: 2 },
      { kind: 'MENU', url: 'm', position: 1 },
      { kind: 'VIDEO', url: 'v', position: 0 },
    ]);
    expect(mediaFromSubmission({})).toEqual([]);
  });
});
