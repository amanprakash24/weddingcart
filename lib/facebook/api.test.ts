import { describe, expect, test } from 'bun:test';
import { authorizeUrl, FacebookError, pagesFromCode, pickPage, publishPost } from './api';

const cfg = { appId: 'app1', appSecret: 's3', redirectUri: 'https://www.example.test/cb' };
type Call = { url: string; body?: string };
function fakeFetch(answers: unknown[]) {
  const calls: Call[] = [];
  const f = (async (url: string, init?: RequestInit) => {
    calls.push({ url, body: init?.body ? String(init.body) : undefined });
    const a = answers.shift();
    return new Response(JSON.stringify(a), { status: a && typeof a === 'object' && 'error' in a ? 400 : 200 });
  }) as unknown as typeof fetch;
  return { f, calls };
}

describe('Facebook Page API', () => {
  test('authorize URL asks for the posting permissions', () => {
    const u = new URL(authorizeUrl(cfg, 'st'));
    expect(u.hostname).toBe('www.facebook.com');
    expect(u.searchParams.get('scope')).toBe('pages_show_list,pages_read_engagement,pages_manage_posts');
    expect(u.searchParams.get('state')).toBe('st');
    expect(u.searchParams.get('redirect_uri')).toBe(cfg.redirectUri);
  });

  test('code → long-lived user token → Page tokens', async () => {
    const { f, calls } = fakeFetch([{ access_token: 'short' }, { access_token: 'long' }, { data: [{ id: 'p1', name: 'Shaadi Shopping', access_token: 'pt', tasks: ['CREATE_CONTENT'] }, { id: 'p2', name: 'Old', tasks: ['ANALYZE'], access_token: 'x' }] }]);
    const pages = await pagesFromCode(cfg, 'c0de', f);
    expect(calls[1].url).toContain('grant_type=fb_exchange_token');
    expect(calls[2].url).toContain('access_token=long');
    expect(pages).toEqual([{ id: 'p1', name: 'Shaadi Shopping', token: 'pt', canPost: true }, { id: 'p2', name: 'Old', token: 'x', canPost: false }]);
  });

  test('pickPage: the only usable one, else the Shaadi Shopping one, else ask again', () => {
    expect(pickPage([{ id: 'a', name: 'X', token: 't', canPost: true }]).id).toBe('a');
    expect(pickPage([{ id: 'a', name: 'X', token: 't', canPost: true }, { id: 'b', name: 'Shaadi Shopping', token: 't', canPost: true }]).id).toBe('b');
    expect(() => pickPage([{ id: 'a', name: 'X', token: 't', canPost: true }, { id: 'b', name: 'Y', token: 't', canPost: true }])).toThrow(/only the Shaadi Shopping Page/);
    expect(() => pickPage([])).toThrow(FacebookError);
  });

  test('one photo → /photos, then the permalink', async () => {
    const { f, calls } = fakeFetch([{ id: 'ph1', post_id: 'p1_5' }, { permalink_url: 'https://www.facebook.com/p1/posts/5' }]);
    const r = await publishPost({ pageId: 'p1', token: 'pt', photoUrls: ['https://img/a.jpg'], caption: 'Hello' }, f);
    expect(calls[0].url).toMatch(/\/p1\/photos$/);
    expect(calls[0].body).toContain('caption=Hello');
    expect(r).toEqual({ postId: 'p1_5', permalink: 'https://www.facebook.com/p1/posts/5' });
  });

  test('several photos → unpublished uploads + one feed post', async () => {
    const { f, calls } = fakeFetch([{ id: 'm1' }, { id: 'm2' }, { id: 'p1_7' }, { permalink_url: null }]);
    const r = await publishPost({ pageId: 'p1', token: 'pt', photoUrls: ['https://img/a.jpg', 'https://img/b.jpg'], caption: 'Two' }, f);
    expect(calls[0].body).toContain('published=false');
    expect(calls[2].url).toMatch(/\/p1\/feed$/);
    expect(decodeURIComponent(calls[2].body!)).toContain('attached_media[1]={"media_fbid":"m2"}');
    expect(r.postId).toBe('p1_7');
  });

  test('a video → /videos with file_url', async () => {
    const { f, calls } = fakeFetch([{ id: 'v1' }]);
    const r = await publishPost({ pageId: 'p1', token: 'pt', photoUrls: [], videoUrl: 'https://vid/a.mp4', caption: 'Reel' }, f);
    expect(calls[0].url).toMatch(/\/p1\/videos$/);
    expect(calls[0].body).toContain('file_url=');
    expect(r.permalink).toBe('https://www.facebook.com/p1/videos/v1');
  });

  test('an expired token says to connect again', async () => {
    const { f } = fakeFetch([{ error: { message: 'Session has expired', code: 190 } }]);
    await expect(publishPost({ pageId: 'p1', token: 'pt', photoUrls: ['https://img/a.jpg'], caption: 'x' }, f)).rejects.toThrow(/Connect Facebook again/);
  });
});
