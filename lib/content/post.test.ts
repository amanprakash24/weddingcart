import { describe, expect, test } from 'bun:test';
import { checkPost, fromIndiaLocal, instagramPhotoUrl, needsUpload, parsePastedPosts, readChannels, reelVideoUrl, toIndiaLocal } from './post';

const now = new Date('2026-12-26T06:00:00Z');
const photo = 'https://res.cloudinary.com/ourcloud/image/upload/v1/venues/lawn.webp';

describe('instagramPhotoUrl', () => {
  test('our Cloudinary photo becomes a 4:5 JPEG', () => {
    expect(instagramPhotoUrl(photo, 'ourcloud')).toBe('https://res.cloudinary.com/ourcloud/image/upload/f_jpg,q_auto:good,c_fill,g_auto,ar_4:5,w_1080/v1/venues/lawn.webp');
  });
  test('another site or another Cloudinary account is refused', () => {
    expect(instagramPhotoUrl('https://example.com/a.jpg', 'ourcloud')).toBeNull();
    expect(instagramPhotoUrl('https://res.cloudinary.com/someone-else/image/upload/a.jpg', 'ourcloud')).toBeNull();
    expect(instagramPhotoUrl('https://res.cloudinary.com/ourcloud/video/upload/a.mp4', 'ourcloud')).toBeNull();
  });
});

describe('checkPost', () => {
  test('a good post passes; photos are de-duplicated', () => {
    const r = checkPost({ caption: ' Hello ', imageUrls: [photo, photo], scheduledFor: '2026-12-28T13:30:00Z' }, 'ourcloud', now);
    expect(r).toEqual({ ok: true, value: { caption: 'Hello', imageUrls: [photo], videoUrl: null, scheduledFor: new Date('2026-12-28T13:30:00Z') } });
  });
  test('refuses an empty caption, no photos, too many photos or hashtags, a past time, an outside photo', () => {
    expect(checkPost({ caption: '', imageUrls: [photo] }, 'ourcloud', now).ok).toBe(false);
    expect(checkPost({ caption: 'x', imageUrls: Array.from({ length: 11 }, (_, i) => `${photo}?${i}`.replace('?', `/${i}`)) }, 'ourcloud', now).ok).toBe(false);
    expect(checkPost({ caption: Array.from({ length: 31 }, (_, i) => `#t${i}`).join(' '), imageUrls: [photo] }, 'ourcloud', now).ok).toBe(false);
    expect(checkPost({ caption: 'x', imageUrls: [photo], scheduledFor: '2026-12-01T00:00:00Z' }, 'ourcloud', now).ok).toBe(false);
    expect(checkPost({ caption: 'x', imageUrls: ['https://example.com/a.jpg'] }, 'ourcloud', now).ok).toBe(false);
    expect(checkPost({ caption: 'x'.repeat(2201), imageUrls: [photo] }, 'ourcloud', now).ok).toBe(false);
  });
});

describe('India time', () => {
  test('the admin box is India time both ways', () => {
    expect(fromIndiaLocal('2026-12-28T19:00')?.toISOString()).toBe('2026-12-28T13:30:00.000Z');
    expect(toIndiaLocal(new Date('2026-12-28T13:30:00Z'))).toBe('2026-12-28T19:00');
    expect(fromIndiaLocal('tomorrow')).toBeNull();
  });
});

describe('parsePastedPosts', () => {
  test('reads several posts with when, photos, note and a multi-line caption', () => {
    const text = `to: instagram\nwhen: 2026-12-28 19:00\nphotos: ${photo}, ${photo}2\nnote: lawn\nLine one\n\nLine two #patna\n---\nphotos: ${photo}\nSecond post`;
    const posts = parsePastedPosts(text);
    expect(posts).toHaveLength(2);
    expect(posts[0]).toEqual({ caption: 'Line one\n\nLine two #patna', imageUrls: [photo, `${photo}2`], when: '2026-12-28 19:00', note: 'lawn', to: 'instagram' });
    expect(posts[1].caption).toBe('Second post');
    expect(posts[1].when).toBe('');
  });
  test('a "when:" line inside the caption stays caption text', () => {
    expect(parsePastedPosts('Hello\nwhen: is your date?')[0].caption).toBe('Hello\nwhen: is your date?');
  });
});

describe('readChannels', () => {
  test('names, short names, both, and the default', () => {
    expect(readChannels('instagram')).toEqual(['INSTAGRAM']);
    expect(readChannels('IG, fb')).toEqual(['INSTAGRAM', 'FACEBOOK']);
    expect(readChannels('both')).toEqual(['INSTAGRAM', 'FACEBOOK']);
    expect(readChannels('')).toEqual(['INSTAGRAM', 'FACEBOOK']);
    expect(readChannels('tiktok')).toBeNull();
  });
});

describe('video and uploads', () => {
  const video = 'https://res.cloudinary.com/ourcloud/video/upload/v1/content/lawn.mov';
  test('our video becomes a 9:16 MP4 for Reels', () => {
    expect(reelVideoUrl(video, 'ourcloud')).toBe('https://res.cloudinary.com/ourcloud/video/upload/f_mp4,vc_h264,ac_aac,q_auto,c_fill,g_auto,ar_9:16,w_1080/v1/content/lawn.mov');
    expect(reelVideoUrl('https://example.com/a.mp4', 'ourcloud')).toBeNull();
  });
  test('a draft may wait for its photo or video; photos and a video are not mixed', () => {
    const r = checkPost({ caption: 'Upload the lawn video', imageUrls: [] }, 'ourcloud', now);
    expect(r.ok && needsUpload(r.value)).toBe(true);
    expect(checkPost({ caption: 'x', videoUrl: video }, 'ourcloud', now)).toMatchObject({ ok: true, value: { videoUrl: video } });
    expect(checkPost({ caption: 'x', videoUrl: video, imageUrls: [photo] }, 'ourcloud', now).ok).toBe(false);
  });
});
