import { contentDeskRepository, type ContentItemWithBlog } from '@/repositories/contentDesk.repository';
import { blogService } from '@/services/blog.service';
import { encryptField, decryptField } from '@/lib/crypto/encryption';
import * as ig from '@/lib/instagram/api';
import * as fb from '@/lib/facebook/api';
import { checkPost, fromIndiaLocal, instagramPhotoUrl, needsUpload, parsePastedPosts, readChannels, reelVideoUrl, type SocialChannel } from '@/lib/content/post';
import { ValidationError } from '@/lib/errors';
import { SITE_URL } from '@/lib/site/siteUrl';
import type { ContentChannel, SocialAccount } from '@/generated/prisma/client';

// The content desk (26 Dec 2026), founder only (/admin/content): one queue for Instagram, Facebook and the blog.
//
//  - Accounts: the founder connects each one on the platform's own sign-in page; tokens are stored encrypted and never
//    sent to a browser. Instagram (26 Dec) and the Facebook Page (27 Dec); approved items for an account that is not
//    connected wait until it is.
//  - Items are DRAFTs until the founder approves them — one at a time or the whole week at once (decision of 26 Dec).
//    A social post with no photo or video yet "needs your upload" and cannot be approved.
//  - Publishing: approved items whose time has come go out on the scheduled run (GET /api/cron/content, every 15
//    minutes) or at once with "Post now". Each is taken with a conditional update, so it is never published twice.
//  - Instagram tokens last 60 days; one 7+ days old is refreshed on a run (Instagram refreshes tokens 24 h or older).

export type ContentDeskDeps = {
  instagramConfig: () => ig.InstagramConfig | null;
  facebookConfig: () => fb.FacebookConfig | null;
  facebook: { pagesFromCode: typeof fb.pagesFromCode; publishPost: typeof fb.publishPost };
  cloudName: () => string | null;
  now: () => Date;
  instagram: { exchangeCode: typeof ig.exchangeCode; refreshToken: typeof ig.refreshToken; whoAmI: typeof ig.whoAmI; publishPost: typeof ig.publishPost };
  publishBlog: (blogId: string) => Promise<{ slug: string }>;
  repo: typeof contentDeskRepository;
  encrypt: (s: string) => string;
  decrypt: (s: string) => string;
};

const REFRESH_AFTER_DAYS = 7;
const CHANNEL_NAMES: Record<ContentChannel, string> = { INSTAGRAM: 'Instagram', FACEBOOK: 'Facebook', BLOG: 'Blog' };
const PUBLISHABLE: ContentChannel[] = ['INSTAGRAM', 'FACEBOOK', 'BLOG'];

function publicItem(i: ContentItemWithBlog) {
  return {
    id: i.id, channel: i.channel, caption: i.caption, imageUrls: i.imageUrls, videoUrl: i.videoUrl, status: i.status,
    scheduledFor: i.scheduledFor, note: i.note, createdBy: i.createdBy, approvedAt: i.approvedAt, publishedAt: i.publishedAt,
    permalink: i.permalink, error: i.error, createdAt: i.createdAt,
    brand: i.brand, brief: i.brief, batchId: i.batchId, rejectReason: i.rejectReason, rejectedAt: i.rejectedAt, revisionOfId: i.revisionOfId,
    needsUpload: i.channel !== 'BLOG' && needsUpload(i),
    blog: i.blog ? { id: i.blog.id, slug: i.blog.slug, title: i.blog.title, status: i.blog.status } : null,
  };
}
export type PublicContentItem = ReturnType<typeof publicItem>;

/** Monday 00:00 India time of the week `day` falls in. */
export function weekStartIndia(day: Date): Date {
  const india = new Date(day.getTime() + 5.5 * 3600_000);
  const dow = (india.getUTCDay() + 6) % 7; // Monday = 0
  const monday = Date.UTC(india.getUTCFullYear(), india.getUTCMonth(), india.getUTCDate() - dow);
  return new Date(monday - 5.5 * 3600_000);
}

type Draft = { channel: ContentChannel; caption: string; imageUrls: string[]; videoUrl: string | null; scheduledFor: Date | null; note: string | null };

export function createContentDeskService(deps: ContentDeskDeps) {
  async function instagramToken(account: SocialAccount): Promise<string> {
    if (!account.accessTokenEnc) throw new ValidationError('Instagram is not connected.');
    let token = deps.decrypt(account.accessTokenEnc);
    const now = deps.now();
    if (account.tokenExpiresAt && account.tokenExpiresAt.getTime() <= now.getTime()) throw new ValidationError('The Instagram connection has expired. Connect Instagram again.');
    if (now.getTime() - (account.tokenSavedAt ?? account.connectedAt).getTime() >= REFRESH_AFTER_DAYS * 86_400_000) {
      try {
        const fresh = await deps.instagram.refreshToken(token);
        await deps.repo.saveToken(account.id, deps.encrypt(fresh.token), fresh.expiresAt);
        token = fresh.token;
      } catch (err) {
        console.error('Instagram token refresh failed (the current one is still used):', err instanceof Error ? err.message : err);
      }
    }
    return token;
  }

  async function publishOne(item: ContentItemWithBlog): Promise<{ ok: true; permalink: string | null } | { ok: false; error: string; waiting?: boolean }> {
    if (!(await deps.repo.updateIf(item.id, ['APPROVED'], { status: 'PUBLISHING', attempts: { increment: 1 } }))) {
      return { ok: false, error: 'This item is already being published or was changed.' };
    }
    try {
      let externalId: string | null = null;
      let permalink: string | null = null;
      if (item.channel === 'BLOG') {
        if (!item.blogId) throw new ValidationError('This blog item has no article.');
        const b = await deps.publishBlog(item.blogId);
        permalink = `${SITE_URL}/blog/${b.slug}`;
      } else if (item.channel === 'INSTAGRAM') {
        const account = await deps.repo.connectedAccount('INSTAGRAM');
        if (!account) throw new ValidationError('Connect Instagram first.');
        const cloud = deps.cloudName();
        const photoUrls = item.imageUrls.map((u) => instagramPhotoUrl(u, cloud)).filter((u): u is string => !!u);
        const videoUrl = item.videoUrl ? reelVideoUrl(item.videoUrl, cloud) : null;
        if (photoUrls.length !== item.imageUrls.length || (item.videoUrl && !videoUrl)) throw new ValidationError('A photo or video is not one of our uploads.');
        try {
          // externalId on an unpublished item = an Instagram container from an earlier run that was not ready yet
          const r = await deps.instagram.publishPost({ igUserId: account.externalId, token: await instagramToken(account), photoUrls, videoUrl, caption: item.caption, containerId: item.externalId });
          externalId = r.mediaId;
          permalink = r.permalink;
        } catch (err) {
          if (err instanceof ig.InstagramNotReady) {
            await deps.repo.updateIf(item.id, ['PUBLISHING'], { status: 'APPROVED', externalId: err.containerId, error: err.message });
            return { ok: false, error: err.message, waiting: true };
          }
          throw err;
        }
      } else if (item.channel === 'FACEBOOK') {
        const account = await deps.repo.connectedAccount('FACEBOOK');
        if (!account?.accessTokenEnc) throw new ValidationError('Connect Facebook first.');
        const cloud = deps.cloudName();
        const photoUrls = item.imageUrls.map((u) => instagramPhotoUrl(u, cloud)).filter((u): u is string => !!u);
        const videoUrl = item.videoUrl ? reelVideoUrl(item.videoUrl, cloud) : null;
        if (photoUrls.length !== item.imageUrls.length || (item.videoUrl && !videoUrl)) throw new ValidationError('A photo or video is not one of our uploads.');
        const r = await deps.facebook.publishPost({ pageId: account.externalId, token: deps.decrypt(account.accessTokenEnc), photoUrls, videoUrl, caption: item.caption });
        externalId = r.postId;
        permalink = r.permalink;
      } else {
        throw new ValidationError(`${CHANNEL_NAMES[item.channel]} cannot be posted yet.`);
      }
      await deps.repo.updateIf(item.id, ['PUBLISHING'], { status: 'PUBLISHED', publishedAt: deps.now(), externalId, permalink, error: null });
      return { ok: true, permalink };
    } catch (err) {
      const error = (err instanceof Error ? err.message : 'Publishing failed').slice(0, 500);
      await deps.repo.updateIf(item.id, ['PUBLISHING'], { status: 'FAILED', error });
      return { ok: false, error };
    }
  }

  function checkDraft(r: { caption?: unknown; imageUrls?: unknown; videoUrl?: unknown; scheduledFor?: unknown }, channel: SocialChannel, note: unknown): Draft {
    const c = checkPost(r, deps.cloudName(), deps.now());
    if (!c.ok) throw new ValidationError(c.error);
    const n = typeof note === 'string' ? note.trim().slice(0, 500) : '';
    return { channel, ...c.value, note: n || null };
  }

  return {
    async status() {
      const accounts = await deps.repo.connectedAccounts();
      const ig = accounts.find((a) => a.platform === 'INSTAGRAM');
      const page = accounts.find((a) => a.platform === 'FACEBOOK');
      return {
        instagram: { configured: !!deps.instagramConfig(), account: ig ? { name: ig.name, connectedAt: ig.connectedAt, tokenExpiresAt: ig.tokenExpiresAt } : null },
        facebook: { configured: !!deps.facebookConfig(), account: page ? { name: page.name, connectedAt: page.connectedAt } : null },
        blogDrafts: await deps.repo.unscheduledBlogDrafts(),
        agent: { configured: !!process.env.ANTHROPIC_API_KEY },
      };
    },

    instagramAuthorizeUrl(state: string): string {
      const config = deps.instagramConfig();
      if (!config) throw new ValidationError('Instagram is not set up on the server yet (INSTAGRAM_APP_ID / INSTAGRAM_APP_SECRET).');
      return ig.authorizeUrl(config, state);
    },

    async connectInstagram(code: string, founderId: string | null): Promise<{ name: string }> {
      const config = deps.instagramConfig();
      if (!config) throw new ValidationError('Instagram is not set up on the server yet.');
      const t = await deps.instagram.exchangeCode(config, code);
      if (!t.permissions.includes('instagram_business_content_publish')) throw new ValidationError('Instagram did not give permission to post. Connect again and allow posting.');
      const me = await deps.instagram.whoAmI(t.token);
      await deps.repo.saveConnection({ platform: 'INSTAGRAM', externalId: me.igUserId || t.igUserId, name: `@${me.username}`, accessTokenEnc: deps.encrypt(t.token), tokenExpiresAt: t.expiresAt, connectedById: founderId });
      return { name: `@${me.username}` };
    },

    facebookAuthorizeUrl(state: string): string {
      const config = deps.facebookConfig();
      if (!config) throw new ValidationError('Facebook is not set up on the server yet (FACEBOOK_APP_ID / FACEBOOK_APP_SECRET).');
      return fb.authorizeUrl(config, state);
    },

    /** The Page the founder allowed becomes the one we post to; its Page token is stored encrypted (it does not expire). */
    async connectFacebook(code: string, founderId: string | null): Promise<{ name: string }> {
      const config = deps.facebookConfig();
      if (!config) throw new ValidationError('Facebook is not set up on the server yet.');
      const page = fb.pickPage(await deps.facebook.pagesFromCode(config, code));
      await deps.repo.saveConnection({ platform: 'FACEBOOK', externalId: page.id, name: page.name, accessTokenEnc: deps.encrypt(page.token), tokenExpiresAt: null, connectedById: founderId });
      return { name: page.name };
    },

    async disconnect(platform: ContentChannel): Promise<void> {
      await deps.repo.disconnect(platform);
    },

    async list(): Promise<PublicContentItem[]> {
      return (await deps.repo.listItems()).map(publicItem);
    },

    /**
     * Social posts from the form or pasted at once (the drafting agent's plan). One post "to: instagram, facebook" becomes
     * one item per channel. Every post is checked; nothing is saved if one is wrong.
     */
    async addPosts(input: { posts?: unknown; pasted?: unknown }, author: { id: string | null; name: string }): Promise<number> {
      const drafts: Draft[] = [];
      const add = (r: Parameters<typeof checkDraft>[0], to: unknown, note: unknown, label: string) => {
        const channels = Array.isArray(to) ? (to.filter((c) => c === 'INSTAGRAM' || c === 'FACEBOOK') as SocialChannel[]) : readChannels(typeof to === 'string' ? to : '');
        if (!channels || channels.length === 0) throw new ValidationError(`${label}Say where it goes: instagram, facebook or both.`);
        try {
          for (const ch of channels) drafts.push(checkDraft(r, ch, note));
        } catch (err) {
          throw new ValidationError(`${label}${err instanceof Error ? err.message : 'Not valid.'}`);
        }
      };
      if (typeof input.pasted === 'string' && input.pasted.trim()) {
        const posts = parsePastedPosts(input.pasted);
        posts.forEach((p, i) => {
          const label = posts.length > 1 ? `Post ${i + 1}: ` : '';
          const when = p.when ? fromIndiaLocal(p.when.replace(' ', 'T')) : null;
          if (p.when && !when) throw new ValidationError(`${label}"${p.when}" is not a time. Write it like 2026-12-28 19:00.`);
          add({ caption: p.caption, imageUrls: p.imageUrls, scheduledFor: when?.toISOString() ?? null }, p.to, p.note, label);
        });
      } else if (Array.isArray(input.posts)) {
        (input.posts as Record<string, unknown>[]).forEach((p, i, all) => add(p, p.channels, p.note, all.length > 1 ? `Post ${i + 1}: ` : ''));
      }
      if (drafts.length === 0) throw new ValidationError('There is no post to add.');
      if (drafts.length > 60) throw new ValidationError('Add at most 30 posts at a time.');
      return deps.repo.createItems(drafts.map((d) => ({ ...d, createdBy: author.name.slice(0, 100), createdById: author.id })));
    },

    /** Puts a draft article on the desk, to be published at its time once approved. */
    async addBlog(input: { blogId?: unknown; scheduledFor?: unknown; note?: unknown }, author: { id: string | null; name: string }): Promise<void> {
      const blog = typeof input.blogId === 'string' ? await deps.repo.findBlog(input.blogId) : null;
      if (!blog) throw new ValidationError('Pick a draft article.');
      if (blog.status !== 'DRAFT') throw new ValidationError('This article is already published.');
      if (blog.queued) throw new ValidationError('This article is already on the content desk.');
      let scheduledFor: Date | null = null;
      if (input.scheduledFor) {
        const d = new Date(String(input.scheduledFor));
        if (Number.isNaN(d.getTime()) || d.getTime() < deps.now().getTime() - 5 * 60_000) throw new ValidationError('Pick a publishing time from now on.');
        scheduledFor = d;
      }
      const note = typeof input.note === 'string' ? input.note.trim().slice(0, 500) || null : null;
      await deps.repo.createItems([{ channel: 'BLOG', caption: blog.title, imageUrls: blog.coverImage ? [blog.coverImage] : [], blogId: blog.id, scheduledFor, note, createdBy: author.name.slice(0, 100), createdById: author.id }]);
    },

    /** Edit an item that is not published yet (caption, photos/video, time, note). An edited approved item needs approving again. */
    async edit(id: string, input: { caption?: unknown; imageUrls?: unknown; videoUrl?: unknown; scheduledFor?: unknown; note?: unknown }): Promise<void> {
      const item = await deps.repo.findItem(id);
      if (!item) throw new ValidationError('This item is not on the desk.');
      const note = input.note === undefined ? item.note : typeof input.note === 'string' ? input.note.trim().slice(0, 500) || null : null;
      const scheduledFor = input.scheduledFor === undefined ? item.scheduledFor?.toISOString() ?? null : input.scheduledFor;
      let data: Record<string, unknown>;
      if (item.channel === 'BLOG') {
        // the article itself is edited in the blog editor; here only its time and note
        const d = scheduledFor ? new Date(String(scheduledFor)) : null;
        if (d && (Number.isNaN(d.getTime()) || d.getTime() < deps.now().getTime() - 5 * 60_000)) throw new ValidationError('Pick a publishing time from now on.');
        data = { scheduledFor: d, note };
      } else {
        const c = checkPost({ caption: input.caption ?? item.caption, imageUrls: input.imageUrls ?? item.imageUrls, videoUrl: input.videoUrl === undefined ? item.videoUrl : input.videoUrl, scheduledFor }, deps.cloudName(), deps.now());
        if (!c.ok) throw new ValidationError(c.error);
        data = { ...c.value, note, externalId: null }; // a waiting Instagram upload is dropped: the post changed
      }
      if (!(await deps.repo.updateIf(id, ['DRAFT', 'APPROVED', 'FAILED'], { ...data, status: 'DRAFT', approvedAt: null, approvedById: null, error: null }))) {
        throw new ValidationError('This item can no longer be changed.');
      }
    },

    async approve(id: string, founderId: string | null): Promise<void> {
      const item = await deps.repo.findItem(id);
      if (!item) throw new ValidationError('This item is not on the desk.');
      if (item.channel !== 'BLOG' && needsUpload(item)) throw new ValidationError('Add the photo or video first.');
      if (item.channel === 'BLOG' && item.blog?.status === 'PUBLISHED') throw new ValidationError('This article is already published.');
      if (item.scheduledFor && item.scheduledFor.getTime() < deps.now().getTime() - 6 * 3600_000) throw new ValidationError('Its time passed more than 6 hours ago. Pick a new time first.');
      if (!(await deps.repo.updateIf(id, ['DRAFT', 'FAILED'], { status: 'APPROVED', approvedAt: deps.now(), approvedById: founderId, error: null }))) {
        throw new ValidationError('Only a draft can be approved.');
      }
    },

    /**
     * "Approve week": every draft scheduled in the week starting `weekOf` (Monday, India time) that is ready — social posts
     * with their photo or video; ones still waiting for an upload stay drafts and are counted.
     */
    async approveWeek(weekOf: unknown, founderId: string | null): Promise<{ approved: number; waitingForUpload: number }> {
      const day = typeof weekOf === 'string' ? new Date(weekOf) : null;
      if (!day || Number.isNaN(day.getTime())) throw new ValidationError('Pick a week.');
      const from = weekStartIndia(day);
      const to = new Date(from.getTime() + 7 * 86_400_000);
      const items = (await deps.repo.listItems()).filter((i) => i.status === 'DRAFT' && i.scheduledFor && i.scheduledFor >= from && i.scheduledFor < to);
      let approved = 0;
      let waitingForUpload = 0;
      for (const i of items) {
        if (i.channel !== 'BLOG' && needsUpload(i)) { waitingForUpload++; continue; }
        if (i.channel === 'BLOG' && i.blog?.status === 'PUBLISHED') continue;
        if (i.scheduledFor!.getTime() < deps.now().getTime() - 6 * 3600_000) continue; // its time is long past
        if (await deps.repo.updateIf(i.id, ['DRAFT'], { status: 'APPROVED', approvedAt: deps.now(), approvedById: founderId, error: null })) approved++;
      }
      return { approved, waitingForUpload };
    },

    async unapprove(id: string): Promise<void> {
      if (!(await deps.repo.updateIf(id, ['APPROVED'], { status: 'DRAFT', approvedAt: null, approvedById: null }))) throw new ValidationError('This item is not waiting to be published.');
    },

    /** "Reject": the founder says no, with a reason (the agent uses it to write a new version). */
    async reject(id: string, reason: unknown): Promise<void> {
      const r = typeof reason === 'string' ? reason.trim().slice(0, 500) : '';
      if (r.length < 3) throw new ValidationError('Say what is wrong, so the next version can fix it.');
      if (!(await deps.repo.updateIf(id, ['DRAFT', 'APPROVED', 'FAILED'], { status: 'REJECTED', rejectReason: r, rejectedAt: deps.now(), approvedAt: null, approvedById: null }))) throw new ValidationError('This item can no longer be rejected.');
    },

    async cancel(id: string): Promise<void> {
      if (!(await deps.repo.updateIf(id, ['DRAFT', 'APPROVED', 'FAILED'], { status: 'CANCELLED' }))) throw new ValidationError('This item can no longer be removed.');
    },

    /** "Post now": an approved item, published at once whatever its time. */
    async publishNow(id: string): Promise<{ permalink: string | null; waiting: boolean }> {
      const item = await deps.repo.findItem(id);
      if (!item || item.status !== 'APPROVED') throw new ValidationError('Approve it first.');
      if (!PUBLISHABLE.includes(item.channel)) throw new ValidationError(`${CHANNEL_NAMES[item.channel]} cannot be posted yet.`);
      if (item.channel === 'INSTAGRAM' && (await deps.repo.publishedSince('INSTAGRAM', new Date(deps.now().getTime() - 86_400_000))) >= ig.DAILY_POST_LIMIT) {
        throw new ValidationError('Instagram allows 50 posts a day from the API. Try tomorrow.');
      }
      const r = await publishOne(item);
      if (r.ok) return { permalink: r.permalink, waiting: false };
      if (r.waiting) return { permalink: null, waiting: true };
      throw new ValidationError(r.error);
    },

    /** The scheduled run: publishes what is due (at most 4 a run, so a backlog is spread out) and keeps tokens fresh. */
    async runDue(): Promise<{ published: number; failed: number; waiting: number }> {
      await deps.repo.releaseStuck(new Date(deps.now().getTime() - 30 * 60_000));
      const igAccount = await deps.repo.connectedAccount('INSTAGRAM');
      const fbAccount = await deps.repo.connectedAccount('FACEBOOK');
      // approved items for an account that is not connected stay approved and wait
      const channels = PUBLISHABLE.filter((c) => (c !== 'INSTAGRAM' || igAccount) && (c !== 'FACEBOOK' || fbAccount));
      const due = await deps.repo.dueItems(deps.now(), channels, 4);
      let published = 0;
      let failed = 0;
      let waiting = 0;
      let igToday = igAccount ? await deps.repo.publishedSince('INSTAGRAM', new Date(deps.now().getTime() - 86_400_000)) : 0;
      for (const item of due) {
        if (item.channel === 'INSTAGRAM' && igToday >= ig.DAILY_POST_LIMIT) continue;
        const r = await publishOne(item);
        if (r.ok) { published++; if (item.channel === 'INSTAGRAM') igToday++; }
        else if (r.waiting) waiting++;
        else failed++;
      }
      if (igAccount && !due.some((d) => d.channel === 'INSTAGRAM')) await instagramToken(igAccount).catch(() => {}); // refresh on quiet days
      return { published, failed, waiting };
    },
  };
}

function instagramConfig(): ig.InstagramConfig | null {
  const appId = process.env.INSTAGRAM_APP_ID;
  const appSecret = process.env.INSTAGRAM_APP_SECRET;
  if (!appId || !appSecret) return null;
  // must match, exactly, the redirect address entered in the Meta app's Instagram settings
  return { appId, appSecret, redirectUri: `${SITE_URL.replace(/\/$/, '')}/api/admin/content/instagram/callback` };
}

function facebookConfig(): fb.FacebookConfig | null {
  const appId = process.env.FACEBOOK_APP_ID;
  const appSecret = process.env.FACEBOOK_APP_SECRET;
  if (!appId || !appSecret) return null;
  // must match, exactly, a "Valid OAuth Redirect URI" in the Meta app's Facebook Login for Business settings
  return { appId, appSecret, redirectUri: `${SITE_URL.replace(/\/$/, '')}/api/admin/content/facebook/callback` };
}

export const contentDeskService = createContentDeskService({
  instagramConfig,
  facebookConfig,
  facebook: { pagesFromCode: fb.pagesFromCode, publishPost: fb.publishPost },
  cloudName: () => process.env.CLOUDINARY_CLOUD_NAME || null,
  now: () => new Date(),
  instagram: { exchangeCode: ig.exchangeCode, refreshToken: ig.refreshToken, whoAmI: ig.whoAmI, publishPost: ig.publishPost },
  publishBlog: async (blogId) => {
    const b = await blogService.update(blogId, { status: 'PUBLISHED' });
    if (!b) throw new ValidationError('The article was not found.');
    return { slug: b.slug };
  },
  repo: contentDeskRepository,
  encrypt: encryptField,
  decrypt: decryptField,
});
