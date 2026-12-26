import { describe, expect, test } from 'bun:test';
import { createContentDeskService, weekStartIndia, type ContentDeskDeps } from './contentDesk.service';
import { InstagramNotReady } from '@/lib/instagram/api';
import type { ContentItem, ContentItemStatus, SocialAccount } from '@/generated/prisma/client';
import type { ContentItemWithBlog } from '@/repositories/contentDesk.repository';

const NOW = new Date('2026-12-26T06:00:00Z'); // Saturday 11:30 India time
const PHOTO = 'https://res.cloudinary.com/ourcloud/image/upload/v1/venues/a.jpg';
const VIDEO = 'https://res.cloudinary.com/ourcloud/video/upload/v1/content/lawn.mp4';

function fakeRepo() {
  const items = new Map<string, ContentItemWithBlog>();
  const blogs = new Map([['b1', { id: 'b1', title: 'Venue guide', slug: 'venue-guide', coverImage: '', status: 'DRAFT' as 'DRAFT' | 'PUBLISHED' }]]);
  const acc = new Map<string, SocialAccount>();
  let n = 0;
  const savedTokens: string[] = [];
  const blogOf = (id: string | null) => {
    const b = id ? blogs.get(id) : null;
    return b ? { id: b.id, slug: b.slug, title: b.title, status: b.status } : null;
  };
  const repo = {
    async connectedAccount(p: string) { const a = acc.get(p); return a && !a.disconnectedAt && a.accessTokenEnc ? a : null; },
    async connectedAccounts() { return [...acc.values()].filter((a) => !a.disconnectedAt); },
    async saveConnection(d: Record<string, unknown>) { const a = { id: `acc-${d.platform}`, tokenSavedAt: NOW, connectedAt: NOW, disconnectedAt: null, updatedAt: NOW, ...d } as SocialAccount; acc.set(a.platform, a); return a; },
    async saveToken(id: string, enc: string, exp: Date) { savedTokens.push(enc); for (const [k, a] of acc) if (a.id === id) acc.set(k, { ...a, accessTokenEnc: enc, tokenExpiresAt: exp, tokenSavedAt: NOW }); },
    async disconnect(p: string) { const a = acc.get(p); if (a) acc.set(p, { ...a, disconnectedAt: NOW, accessTokenEnc: null }); return 1; },
    async createItems(rows: Record<string, unknown>[]) {
      for (const r of rows) {
        const id = `i${++n}`;
        items.set(id, { id, status: 'DRAFT', approvedAt: null, approvedById: null, publishedAt: null, externalId: null, permalink: null, error: null, attempts: 0, createdAt: NOW, updatedAt: NOW, note: null, createdById: null, scheduledFor: null, videoUrl: null, blogId: null, imageUrls: [], ...r, blog: blogOf((r.blogId as string) ?? null) } as unknown as ContentItemWithBlog);
      }
      return rows.length;
    },
    async findItem(id: string) { const i = items.get(id); return i ? { ...i, blog: blogOf(i.blogId) } : null; },
    async listItems() { return [...items.values()].map((i) => ({ ...i, blog: blogOf(i.blogId) })); },
    async unscheduledBlogDrafts() { return [...blogs.values()].filter((b) => b.status === 'DRAFT' && ![...items.values()].some((i) => i.blogId === b.id)); },
    async findBlog(id: string) { const b = blogs.get(id); return b ? { ...b, queued: [...items.values()].some((i) => i.blogId === id) } : null; },
    async updateIf(id: string, from: ContentItemStatus[], data: Record<string, unknown>) {
      const i = items.get(id);
      if (!i || !from.includes(i.status)) return false;
      const next = { ...i } as Record<string, unknown>;
      for (const [k, v] of Object.entries(data)) next[k] = v && typeof v === 'object' && 'increment' in (v as object) ? (i[k as keyof ContentItem] as number) + (v as { increment: number }).increment : v;
      items.set(id, next as ContentItemWithBlog);
      return true;
    },
    async approveBetween() { return 0; },
    async dueItems(now: Date, channels: string[], take: number) { return [...items.values()].filter((i) => i.status === 'APPROVED' && channels.includes(i.channel) && (!i.scheduledFor || i.scheduledFor <= now)).slice(0, take).map((i) => ({ ...i, blog: blogOf(i.blogId) })); },
    async publishedSince(channel: string) { return [...items.values()].filter((i) => i.channel === channel && i.status === 'PUBLISHED').length; },
    async releaseStuck() { return 0; },
  };
  return {
    repo, items, blogs, savedTokens,
    accounts: acc,
    connectPage: () => { acc.set('FACEBOOK', { id: 'acc-FACEBOOK', platform: 'FACEBOOK', externalId: 'page1', name: 'Shaadi Shopping', accessTokenEnc: 'enc:ptok', tokenExpiresAt: null, tokenSavedAt: NOW, connectedById: null, connectedAt: NOW, disconnectedAt: null, updatedAt: NOW } as SocialAccount); },
    connect: (a: Partial<SocialAccount> = {}) => { acc.set('INSTAGRAM', { id: 'acc', platform: 'INSTAGRAM', externalId: '17841', name: '@shaadishopping', accessTokenEnc: 'enc:tok', tokenExpiresAt: new Date('2027-02-01'), tokenSavedAt: NOW, connectedById: null, connectedAt: NOW, disconnectedAt: null, updatedAt: NOW, ...a } as SocialAccount); },
  };
}

function setup(over: Partial<ContentDeskDeps['instagram']> = {}) {
  const f = fakeRepo();
  const posted: { photoUrls: string[]; videoUrl?: string | null; caption: string; containerId?: string | null }[] = [];
  const publishedBlogs: string[] = [];
  const fbPosted: { pageId: string; token: string; photoUrls: string[]; videoUrl?: string | null; caption: string }[] = [];
  const deps: ContentDeskDeps = {
    instagramConfig: () => ({ appId: 'app', appSecret: 'secret', redirectUri: 'https://x.test/cb' }),
    facebookConfig: () => ({ appId: 'fbapp', appSecret: 'fbsecret', redirectUri: 'https://x.test/fbcb' }),
    facebook: {
      pagesFromCode: async () => [{ id: 'old', name: 'Someone else', token: 'x', canPost: false }, { id: 'page1', name: 'Shaadi Shopping', token: 'ptok', canPost: true }],
      publishPost: async (i) => { fbPosted.push(i); return { postId: 'page1_99', permalink: 'https://www.facebook.com/page1/posts/99' }; },
    },
    cloudName: () => 'ourcloud',
    now: () => NOW,
    instagram: {
      exchangeCode: async () => ({ igUserId: '17841', token: 'tok', expiresAt: new Date('2027-02-24'), permissions: ['instagram_business_basic', 'instagram_business_content_publish'] }),
      refreshToken: async () => ({ token: 'tok2', expiresAt: new Date('2027-03-01') }),
      whoAmI: async () => ({ igUserId: '17841', username: 'shaadishopping' }),
      publishPost: async (i) => { posted.push(i); return { mediaId: 'm1', permalink: 'https://www.instagram.com/p/abc/' }; },
      ...over,
    },
    publishBlog: async (id) => { publishedBlogs.push(id); f.blogs.get(id)!.status = 'PUBLISHED'; return { slug: f.blogs.get(id)!.slug }; },
    repo: f.repo as unknown as ContentDeskDeps['repo'],
    encrypt: (s) => `enc:${s}`,
    decrypt: (s) => s.replace(/^enc:/, ''),
  };
  return { svc: createContentDeskService(deps), ...f, posted, publishedBlogs, fbPosted };
}
const team = { id: null, name: 'Team' };

describe('weekStartIndia', () => {
  test('Monday 00:00 India time', () => {
    expect(weekStartIndia(NOW).toISOString()).toBe('2026-12-20T18:30:00.000Z'); // Mon 21 Dec 00:00 IST
    expect(weekStartIndia(new Date('2026-12-20T18:30:00Z')).toISOString()).toBe('2026-12-20T18:30:00.000Z');
    expect(weekStartIndia(new Date('2026-12-20T18:29:00Z')).toISOString()).toBe('2026-12-13T18:30:00.000Z');
  });
});

describe('connect Instagram', () => {
  test('stores the token encrypted under @username', async () => {
    const { svc } = setup();
    expect(await svc.connectInstagram('code', 'founder')).toEqual({ name: '@shaadishopping' });
    expect((await svc.status()).instagram.account?.name).toBe('@shaadishopping');
  });
  test('refuses a connection without permission to post', async () => {
    const { svc } = setup({ exchangeCode: async () => ({ igUserId: '1', token: 't', expiresAt: NOW, permissions: ['instagram_business_basic'] }) });
    await expect(svc.connectInstagram('code', null)).rejects.toThrow(/permission to post/);
  });
});

describe('adding', () => {
  test('one pasted post to both channels = two items; India time; one bad post saves none', async () => {
    const { svc, items } = setup();
    expect(await svc.addPosts({ pasted: `to: both\nwhen: 2026-12-28 19:00\nphotos: ${PHOTO}\nFirst\n---\nto: instagram\nSecond, photo to come` }, team)).toBe(3);
    const all = [...items.values()];
    expect(all.map((i) => i.channel)).toEqual(['INSTAGRAM', 'FACEBOOK', 'INSTAGRAM']);
    expect(all[0].scheduledFor?.toISOString()).toBe('2026-12-28T13:30:00.000Z');
    await expect(svc.addPosts({ pasted: `photos: ${PHOTO}\nGood\n---\nto: tiktok\nBad` }, team)).rejects.toThrow(/Post 2/);
    expect(items.size).toBe(3);
  });
  test('a draft article goes on the desk once', async () => {
    const { svc } = setup();
    await svc.addBlog({ blogId: 'b1', scheduledFor: '2026-12-29T04:30:00Z' }, team);
    await expect(svc.addBlog({ blogId: 'b1' }, team)).rejects.toThrow(/already on the content desk/);
    expect((await svc.status()).blogDrafts).toHaveLength(0);
  });
});

describe('approving and publishing', () => {
  test('nothing goes out until approved', async () => {
    const { svc, connect, posted } = setup();
    connect();
    await svc.addPosts({ posts: [{ caption: 'Hi', imageUrls: [PHOTO], channels: ['INSTAGRAM'] }] }, team);
    expect(await svc.runDue()).toMatchObject({ published: 0 });
    expect(posted).toHaveLength(0);
  });

  test('an approved due post goes out once, with Instagram-shaped photos', async () => {
    const { svc, connect, posted, items } = setup();
    connect();
    await svc.addPosts({ posts: [{ caption: 'Hi', imageUrls: [PHOTO], channels: ['INSTAGRAM'] }] }, team);
    await svc.approve('i1', 'founder');
    expect(await svc.runDue()).toMatchObject({ published: 1 });
    expect(await svc.runDue()).toMatchObject({ published: 0 });
    expect(posted).toHaveLength(1);
    expect(posted[0].photoUrls[0]).toContain('/image/upload/f_jpg,');
    expect(items.get('i1')).toMatchObject({ status: 'PUBLISHED', permalink: 'https://www.instagram.com/p/abc/' });
  });

  test('a post waiting for an upload cannot be approved; after the upload it can', async () => {
    const { svc } = setup();
    await svc.addPosts({ posts: [{ caption: 'Lawn video', channels: ['INSTAGRAM'] }] }, team);
    expect((await svc.list())[0].needsUpload).toBe(true);
    await expect(svc.approve('i1', null)).rejects.toThrow(/photo or video/);
    await svc.edit('i1', { videoUrl: VIDEO });
    await svc.approve('i1', null);
    expect((await svc.list())[0]).toMatchObject({ status: 'APPROVED', needsUpload: false });
  });

  test('approve week: ready drafts of that week only; ones waiting for an upload are counted', async () => {
    const { svc, items } = setup();
    await svc.addPosts({ pasted: `to: instagram\nwhen: 2026-12-26 19:00\nphotos: ${PHOTO}\nThis week\n---\nto: instagram\nwhen: 2026-12-27 19:00\nNeeds a photo\n---\nto: instagram\nwhen: 2026-12-29 19:00\nphotos: ${PHOTO}\nNext week` }, team);
    await svc.addBlog({ blogId: 'b1', scheduledFor: '2026-12-27T04:30:00Z' }, team);
    expect(await svc.approveWeek('2026-12-26T06:00:00Z', 'founder')).toEqual({ approved: 2, waitingForUpload: 1 });
    expect([...items.values()].map((i) => i.status)).toEqual(['APPROVED', 'DRAFT', 'DRAFT', 'APPROVED']);
  });

  test('an approved blog item publishes the article and links to it', async () => {
    const { svc, publishedBlogs, items } = setup();
    await svc.addBlog({ blogId: 'b1' }, team);
    await svc.approve('i1', null);
    await svc.runDue();
    expect(publishedBlogs).toEqual(['b1']);
    expect(items.get('i1')?.permalink).toMatch(/\/blog\/venue-guide$/);
  });

  test('Facebook items wait (approved) until the Page is connected, then go out on the next run', async () => {
    const { svc, connect, connectPage, items, fbPosted } = setup();
    connect();
    await svc.addPosts({ posts: [{ caption: 'Hi', imageUrls: [PHOTO], channels: ['FACEBOOK'] }] }, team);
    await svc.approve('i1', null);
    await svc.runDue();
    expect(items.get('i1')?.status).toBe('APPROVED');
    await expect(svc.publishNow('i1')).rejects.toThrow(/Connect Facebook first/);
    expect(items.get('i1')?.status).toBe('FAILED');
    await svc.approve('i1', null);
    connectPage();
    expect(await svc.runDue()).toEqual({ published: 1, failed: 0, waiting: 0 });
    expect(items.get('i1')?.status).toBe('PUBLISHED');
    expect(items.get('i1')?.permalink).toBe('https://www.facebook.com/page1/posts/99');
    expect(fbPosted[0].pageId).toBe('page1');
    expect(fbPosted[0].token).toBe('ptok');
    expect(fbPosted[0].photoUrls[0]).toContain('/image/upload/f_jpg');
  });

  test('connect Facebook picks the Page that can be posted on and stores its token encrypted', async () => {
    const { svc, accounts } = setup();
    expect(await svc.connectFacebook('code', 'founder')).toEqual({ name: 'Shaadi Shopping' });
    expect(accounts.get('FACEBOOK')?.externalId).toBe('page1');
    expect(accounts.get('FACEBOOK')?.accessTokenEnc).toBe('enc:ptok');
    expect((await svc.status()).facebook.account?.name).toBe('Shaadi Shopping');
  });

  test('a video Instagram is still preparing waits, and the next run reuses the same upload', async () => {
    let calls = 0;
    const { svc, connect, items, posted } = setup({
      publishPost: async (i) => { posted.push(i); calls++; if (calls === 1) throw new InstagramNotReady('c-42'); return { mediaId: 'm9', permalink: null }; },
    });
    connect();
    await svc.addPosts({ posts: [{ caption: 'Reel', videoUrl: VIDEO, channels: ['INSTAGRAM'] }] }, team);
    await svc.approve('i1', null);
    expect(await svc.runDue()).toMatchObject({ waiting: 1 });
    expect(items.get('i1')).toMatchObject({ status: 'APPROVED', externalId: 'c-42' });
    expect(await svc.runDue()).toMatchObject({ published: 1 });
    expect(posted[1].containerId).toBe('c-42');
    expect(posted[0].videoUrl).toContain('/video/upload/f_mp4,');
  });

  test('editing an approved post sends it back to draft', async () => {
    const { svc, items } = setup();
    await svc.addPosts({ posts: [{ caption: 'Hi', imageUrls: [PHOTO], channels: ['INSTAGRAM'] }] }, team);
    await svc.approve('i1', null);
    await svc.edit('i1', { caption: 'Changed' });
    expect(items.get('i1')).toMatchObject({ status: 'DRAFT', caption: 'Changed', approvedAt: null });
  });

  test('a failure keeps the reason and can be approved again', async () => {
    const { svc, connect, items } = setup({ publishPost: async () => { throw new Error('Instagram said no'); } });
    connect();
    await svc.addPosts({ posts: [{ caption: 'Hi', imageUrls: [PHOTO], channels: ['INSTAGRAM'] }] }, team);
    await svc.approve('i1', null);
    expect(await svc.runDue()).toMatchObject({ failed: 1 });
    expect(items.get('i1')).toMatchObject({ status: 'FAILED', error: 'Instagram said no' });
    await svc.approve('i1', null);
    expect(items.get('i1')?.status).toBe('APPROVED');
  });

  test('a cancelled item cannot be approved or posted', async () => {
    const { svc } = setup();
    await svc.addPosts({ posts: [{ caption: 'Hi', imageUrls: [PHOTO], channels: ['INSTAGRAM'] }] }, team);
    await svc.cancel('i1');
    await expect(svc.approve('i1', null)).rejects.toThrow();
    await expect(svc.publishNow('i1')).rejects.toThrow(/Approve/);
  });
});

describe('Instagram token', () => {
  test('a token 7+ days old is refreshed and stored encrypted', async () => {
    const { svc, connect, savedTokens } = setup();
    connect({ tokenSavedAt: new Date('2026-12-10T00:00:00Z') });
    await svc.runDue();
    expect(savedTokens).toEqual(['enc:tok2']);
  });
  test('an expired connection is reported on the post, not used', async () => {
    const { svc, connect, items } = setup();
    connect({ tokenExpiresAt: new Date('2026-12-01') });
    await svc.addPosts({ posts: [{ caption: 'Hi', imageUrls: [PHOTO], channels: ['INSTAGRAM'] }] }, team);
    await svc.approve('i1', null);
    await svc.runDue();
    expect(items.get('i1')?.error).toMatch(/expired/);
  });
});
