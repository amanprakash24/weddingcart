import { describe, expect, test } from 'bun:test';
import { authorizeUrl, exchangeCode, InstagramError, InstagramNotReady, publishPost } from './api';

type Call = { url: string; method: string; body: string };
function fakeFetch(answers: ((c: Call) => unknown)[]) {
  const calls: Call[] = [];
  const f = (async (url: string | URL, init?: RequestInit) => {
    const c = { url: String(url), method: init?.method ?? 'GET', body: init?.body ? String(init.body) : '' };
    calls.push(c);
    const next = answers.shift();
    const data = next ? next(c) : {};
    const status = (data as { __status?: number }).__status ?? 200;
    return new Response(JSON.stringify(data), { status });
  }) as unknown as typeof fetch;
  return { f, calls };
}
const noSleep = async () => {};
const config = { appId: 'app1', appSecret: 'sec', redirectUri: 'https://www.example.test/api/admin/content/instagram/callback' };

describe('sign-in', () => {
  test('the authorize link asks to read and post, with the state', () => {
    const u = new URL(authorizeUrl(config, 'st8'));
    expect(u.origin + u.pathname).toBe('https://www.instagram.com/oauth/authorize');
    expect(u.searchParams.get('scope')).toBe('instagram_business_basic,instagram_business_content_publish');
    expect(u.searchParams.get('state')).toBe('st8');
    expect(u.searchParams.get('response_type')).toBe('code');
  });
  test('code → short token → long token; the "#_" ending is removed', async () => {
    const { f, calls } = fakeFetch([
      () => ({ data: [{ access_token: 'short', user_id: 1784, permissions: 'instagram_business_basic,instagram_business_content_publish' }] }),
      () => ({ access_token: 'long', token_type: 'bearer', expires_in: 5184000 }),
    ]);
    const r = await exchangeCode(config, 'abc#_', f);
    expect(r).toMatchObject({ igUserId: '1784', token: 'long', permissions: ['instagram_business_basic', 'instagram_business_content_publish'] });
    expect(calls[0].body).toMatch(/(^|&)code=abc(&|$)/);
    expect(calls[0].body).not.toContain('%23_');
    expect(calls[1].url).toContain('grant_type=ig_exchange_token');
  });
  test("Instagram's error message is passed on", async () => {
    const { f } = fakeFetch([() => ({ __status: 400, error: { message: 'Invalid code' } })]);
    await expect(exchangeCode(config, 'x', f)).rejects.toThrow('Invalid code');
  });
});

describe('publishing', () => {
  test('one photo: container with caption → ready → publish → link', async () => {
    const { f, calls } = fakeFetch([() => ({ id: 'c1' }), () => ({ status_code: 'FINISHED' }), () => ({ id: 'm1' }), () => ({ permalink: 'https://www.instagram.com/p/x/' })]);
    expect(await publishPost({ igUserId: '1784', token: 't', photoUrls: ['https://img/a.jpg'], caption: 'Hi' }, f, noSleep)).toEqual({ mediaId: 'm1', permalink: 'https://www.instagram.com/p/x/' });
    expect(calls[0].url).toMatch(/\/1784\/media$/);
    expect(calls[0].body).toContain('image_url=https%3A%2F%2Fimg%2Fa.jpg');
    expect(calls[2].url).toMatch(/\/1784\/media_publish$/);
    expect(calls[2].body).toContain('creation_id=c1');
  });
  test('carousel: one child per photo, then a CAROUSEL container', async () => {
    const { f, calls } = fakeFetch([() => ({ id: 'k1' }), () => ({ id: 'k2' }), () => ({ status_code: 'FINISHED' }), () => ({ status_code: 'FINISHED' }), () => ({ id: 'car' }), () => ({ status_code: 'FINISHED' }), () => ({ id: 'm2' }), () => ({})]);
    await publishPost({ igUserId: '1784', token: 't', photoUrls: ['https://img/a.jpg', 'https://img/b.jpg'], caption: 'Two' }, f, noSleep);
    expect(calls[0].body).toContain('is_carousel_item=true');
    expect(calls[4].body).toContain('media_type=CAROUSEL');
    expect(calls[4].body).toContain('children=k1%2Ck2');
  });
  test('a video not ready in time → InstagramNotReady with its container; next time that container is published', async () => {
    const { f } = fakeFetch([() => ({ id: 'reel1' }), ...Array.from({ length: 8 }, () => () => ({ status_code: 'IN_PROGRESS' }))]);
    const err = await publishPost({ igUserId: '1784', token: 't', photoUrls: [], videoUrl: 'https://vid/a.mp4', caption: 'Reel' }, f, noSleep).catch((e) => e);
    expect(err).toBeInstanceOf(InstagramNotReady);
    expect((err as InstagramNotReady).containerId).toBe('reel1');
    const again = fakeFetch([() => ({ status_code: 'FINISHED' }), () => ({ id: 'm3' }), () => ({})]);
    expect((await publishPost({ igUserId: '1784', token: 't', photoUrls: [], videoUrl: 'https://vid/a.mp4', caption: 'Reel', containerId: 'reel1' }, again.f, noSleep)).mediaId).toBe('m3');
    expect(again.calls[0].url).toContain('/reel1?');
  });
  test('a container Instagram could not prepare is an error, not a wait', async () => {
    const { f } = fakeFetch([() => ({ id: 'c1' }), () => ({ status_code: 'ERROR' })]);
    const err = await publishPost({ igUserId: '1', token: 't', photoUrls: ['https://img/a.jpg'], caption: 'x' }, f, noSleep).catch((e) => e);
    expect(err).toBeInstanceOf(InstagramError);
    expect(err).not.toBeInstanceOf(InstagramNotReady);
  });
});
