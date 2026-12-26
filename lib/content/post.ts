// Rules for a social post on the content desk (/admin/content, services/contentDesk.service.ts).
//
// Photos: only our own Cloudinary uploads (the listing photos and blog images), so nothing from another site is posted.
// Instagram accepts JPEG only and crops to its own shapes, so every photo is sent through a Cloudinary transformation that
// makes it a 1080-wide 4:5 JPEG with the subject kept in frame (portrait 4:5 shows largest in the feed).

export const MAX_PHOTOS = 10;
export const MAX_CAPTION = 2200; // Instagram's limit
export const MAX_HASHTAGS = 30; // Instagram's limit

const INSTAGRAM_SHAPE = 'f_jpg,q_auto:good,c_fill,g_auto,ar_4:5,w_1080';
const CLOUDINARY = /^https:\/\/res\.cloudinary\.com\/([a-z0-9_-]+)\/image\/upload\/(.+)$/i;

/** The Instagram-ready address of one of our photos, or null when it is not a Cloudinary image upload. */
export function instagramPhotoUrl(url: string, cloudName?: string | null): string | null {
  const m = CLOUDINARY.exec(url.trim());
  if (!m) return null;
  if (cloudName && m[1].toLowerCase() !== cloudName.toLowerCase()) return null; // our account only
  if (/[\s"'<>]/.test(m[2])) return null;
  return `https://res.cloudinary.com/${m[1]}/image/upload/${INSTAGRAM_SHAPE}/${m[2]}`;
}

const CLOUDINARY_VIDEO = /^https:\/\/res\.cloudinary\.com\/([a-z0-9_-]+)\/video\/upload\/(.+)$/i;
// Instagram Reels / Facebook video: MP4, H.264 video + AAC sound, portrait 9:16 (Reels' own shape)
const REEL_SHAPE = 'f_mp4,vc_h264,ac_aac,q_auto,c_fill,g_auto,ar_9:16,w_1080';

/** The platform-ready address of one of our videos, or null when it is not a Cloudinary video upload. */
export function reelVideoUrl(url: string, cloudName?: string | null): string | null {
  const m = CLOUDINARY_VIDEO.exec(url.trim());
  if (!m) return null;
  if (cloudName && m[1].toLowerCase() !== cloudName.toLowerCase()) return null;
  if (/[\s"'<>]/.test(m[2])) return null;
  return `https://res.cloudinary.com/${m[1]}/video/upload/${REEL_SHAPE}/${m[2]}`;
}

export type PostDraft = { caption: string; imageUrls: string[]; videoUrl: string | null; scheduledFor: Date | null };

/** A social post is ready to approve only with its photo(s) or video; until then it waits for the founder's upload. */
export const needsUpload = (p: { imageUrls: string[]; videoUrl: string | null }) => p.imageUrls.length === 0 && !p.videoUrl;

export function checkPost(input: { caption?: unknown; imageUrls?: unknown; videoUrl?: unknown; scheduledFor?: unknown }, cloudName: string | null, now: Date): { ok: true; value: PostDraft } | { ok: false; error: string } {
  const caption = typeof input.caption === 'string' ? input.caption.replace(/\r\n/g, '\n').trim() : '';
  if (!caption) return { ok: false, error: 'Write a caption.' };
  if (caption.length > MAX_CAPTION) return { ok: false, error: `The caption is ${caption.length} characters; Instagram allows ${MAX_CAPTION}.` };
  const tags = caption.match(/#[\p{L}\p{N}_]+/gu) ?? [];
  if (tags.length > MAX_HASHTAGS) return { ok: false, error: `The caption has ${tags.length} hashtags; Instagram allows ${MAX_HASHTAGS}.` };

  const raw = Array.isArray(input.imageUrls) ? input.imageUrls : typeof input.imageUrls === 'string' ? input.imageUrls.split(/[\s,]+/) : [];
  const urls = [...new Set(raw.filter((u): u is string => typeof u === 'string').map((u) => u.trim()).filter(Boolean))];
  if (urls.length > MAX_PHOTOS) return { ok: false, error: `Instagram allows ${MAX_PHOTOS} photos in one post.` };
  const bad = urls.find((u) => !instagramPhotoUrl(u, cloudName));
  if (bad) return { ok: false, error: `Only photos uploaded to Shaadi Shopping can be posted. This one is not: ${bad.slice(0, 80)}` };
  const video = typeof input.videoUrl === 'string' && input.videoUrl.trim() ? input.videoUrl.trim() : null;
  if (video && !reelVideoUrl(video, cloudName)) return { ok: false, error: 'Only videos uploaded to Shaadi Shopping can be posted.' };
  if (video && urls.length > 0) return { ok: false, error: 'A post has photos or one video, not both.' };

  let scheduledFor: Date | null = null;
  if (input.scheduledFor !== undefined && input.scheduledFor !== null && input.scheduledFor !== '') {
    const d = new Date(String(input.scheduledFor));
    if (Number.isNaN(d.getTime())) return { ok: false, error: 'The posting time is not a date.' };
    if (d.getTime() < now.getTime() - 5 * 60_000) return { ok: false, error: 'The posting time is in the past.' };
    if (d.getTime() > now.getTime() + 90 * 86_400_000) return { ok: false, error: 'Schedule posts at most 90 days ahead.' };
    scheduledFor = d;
  }
  return { ok: true, value: { caption, imageUrls: urls, videoUrl: video, scheduledFor } };
}

/** "2026-12-28T19:00" typed as India time (the admin's date-time box) → the instant. */
export function fromIndiaLocal(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const d = new Date(`${value}:00+05:30`);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** The instant shown in the admin's date-time box, India time. */
export function toIndiaLocal(d: Date): string {
  return new Date(d.getTime() + 5.5 * 3600_000).toISOString().slice(0, 16);
}

export const SOCIAL_CHANNELS = ['INSTAGRAM', 'FACEBOOK'] as const;
export type SocialChannel = (typeof SOCIAL_CHANNELS)[number];

/** "instagram, fb" → ['INSTAGRAM', 'FACEBOOK']; null when a name is not a channel. Empty = Instagram + Facebook. */
export function readChannels(text: string): SocialChannel[] | null {
  const names = text.split(/[\s,+/&]+/).map((n) => n.trim().toLowerCase()).filter(Boolean);
  if (names.length === 0) return ['INSTAGRAM', 'FACEBOOK'];
  const out = new Set<SocialChannel>();
  for (const n of names) {
    if (n === 'instagram' || n === 'ig' || n === 'insta') out.add('INSTAGRAM');
    else if (n === 'facebook' || n === 'fb') out.add('FACEBOOK');
    else if (n === 'both' || n === 'all') { out.add('INSTAGRAM'); out.add('FACEBOOK'); }
    else return null;
  }
  return [...out];
}

/**
 * Several posts pasted at once (the drafting agent's plan). Posts are separated by a line of three dashes; in each, lines
 * starting "to:", "when:", "photos:" and "note:" set those, and the rest is the caption. "to:" left out = Instagram + Facebook.
 *
 *   to: instagram, facebook
 *   when: 2026-12-28 19:00
 *   photos: https://res.cloudinary.com/…/a.jpg, https://res.cloudinary.com/…/b.jpg
 *   note: Imperial Garden lawn, January dates
 *   Caption text…
 *   ---
 */
export function parsePastedPosts(text: string): { caption: string; imageUrls: string[]; when: string; note: string; to: string }[] {
  return text
    .replace(/\r\n/g, '\n')
    .split(/^\s*-{3,}\s*$/m)
    .map((block) => {
      let when = '';
      let note = '';
      let to = '';
      const photos: string[] = [];
      const captionLines: string[] = [];
      let inCaption = false;
      for (const line of block.split('\n')) {
        const m = !inCaption ? /^\s*(to|when|photos|note)\s*:\s*(.*)$/i.exec(line) : null;
        if (m) {
          const key = m[1].toLowerCase();
          if (key === 'when') when = m[2].trim();
          else if (key === 'to') to = m[2].trim();
          else if (key === 'note') note = m[2].trim();
          else photos.push(...m[2].split(/[\s,]+/).filter(Boolean));
          continue;
        }
        if (!inCaption && !line.trim()) continue;
        inCaption = true;
        captionLines.push(line);
      }
      return { caption: captionLines.join('\n').trim(), imageUrls: photos, when, note, to };
    })
    .filter((p) => p.caption || p.imageUrls.length > 0);
}
