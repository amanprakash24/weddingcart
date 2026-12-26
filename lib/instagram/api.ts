// Instagram API with Instagram Login (Meta docs read 26 Dec 2026: instagram-platform/instagram-api-with-instagram-login,
// business-login, content-publishing, refresh_access_token). Business or creator account; no Facebook Page needed.
//
//  1. The founder is sent to https://www.instagram.com/oauth/authorize and approves.
//  2. The one-time code → a short-lived token (1 hour) at api.instagram.com → a long-lived token (60 days) at
//     graph.instagram.com. Long-lived tokens at least 24 hours old can be refreshed for another 60 days.
//  3. A post: create a media container from a public JPEG URL (one per photo, plus a CAROUSEL container for 2–10; a video is
//     one REELS container), wait for
//     status_code FINISHED, then media_publish. Instagram limits an account to 50 API posts in 24 hours (the page also says
//     100; the lower number is used).
// Every call takes `fetchImpl` so tests never reach Instagram. No token is ever logged.

export const SCOPES = ['instagram_business_basic', 'instagram_business_content_publish'] as const;
export const DAILY_POST_LIMIT = 50;

const GRAPH = () => `https://graph.instagram.com/${process.env.INSTAGRAM_API_VERSION || 'v23.0'}`;

export type InstagramConfig = { appId: string; appSecret: string; redirectUri: string };

export class InstagramError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
    this.name = 'InstagramError';
  }
}

/** Instagram is still preparing the upload (videos take minutes): publish the same container on the next run. */
export class InstagramNotReady extends InstagramError {
  constructor(readonly containerId: string) {
    super('Instagram is still preparing this upload; it will be posted on the next run.');
    this.name = 'InstagramNotReady';
  }
}

type Fetch = typeof fetch;

async function readJson(res: Response): Promise<Record<string, unknown>> {
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok || data.error) {
    const e = (data.error ?? {}) as { message?: string; error_user_msg?: string };
    const msg = e.error_user_msg || e.message || (typeof data.error_message === 'string' ? data.error_message : '') || `Instagram answered ${res.status}`;
    throw new InstagramError(msg, res.status);
  }
  return data;
}

export function authorizeUrl(config: InstagramConfig, state: string): string {
  const q = new URLSearchParams({
    client_id: config.appId,
    redirect_uri: config.redirectUri,
    response_type: 'code',
    scope: SCOPES.join(','),
    state,
  });
  return `https://www.instagram.com/oauth/authorize?${q.toString()}`;
}

/** The one-time code from the redirect → a long-lived token for the account. */
export async function exchangeCode(config: InstagramConfig, rawCode: string, fetchImpl: Fetch = fetch): Promise<{ igUserId: string; token: string; expiresAt: Date; permissions: string[] }> {
  const code = rawCode.replace(/#_$/, ''); // Instagram appends "#_" to the code
  const body = new URLSearchParams({ client_id: config.appId, client_secret: config.appSecret, grant_type: 'authorization_code', redirect_uri: config.redirectUri, code });
  const short = await readJson(await fetchImpl('https://api.instagram.com/oauth/access_token', { method: 'POST', body, headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }));
  const row = (Array.isArray(short.data) ? short.data[0] : short) as { access_token?: string; user_id?: string | number; permissions?: string | string[] };
  if (!row?.access_token || row.user_id === undefined) throw new InstagramError('Instagram did not return an access token.');
  const permissions = Array.isArray(row.permissions) ? row.permissions : String(row.permissions ?? '').split(',').map((p) => p.trim()).filter(Boolean);
  const q = new URLSearchParams({ grant_type: 'ig_exchange_token', client_secret: config.appSecret, access_token: row.access_token });
  const long = await readJson(await fetchImpl(`https://graph.instagram.com/access_token?${q.toString()}`));
  return { igUserId: String(row.user_id), ...longLived(long), permissions };
}

function longLived(data: Record<string, unknown>): { token: string; expiresAt: Date } {
  if (typeof data.access_token !== 'string') throw new InstagramError('Instagram did not return a long-lived token.');
  const seconds = Number(data.expires_in) || 60 * 86_400;
  return { token: data.access_token, expiresAt: new Date(Date.now() + seconds * 1000) };
}

export async function refreshToken(token: string, fetchImpl: Fetch = fetch): Promise<{ token: string; expiresAt: Date }> {
  const q = new URLSearchParams({ grant_type: 'ig_refresh_token', access_token: token });
  return longLived(await readJson(await fetchImpl(`https://graph.instagram.com/refresh_access_token?${q.toString()}`)));
}

/** The account's id and @username. */
export async function whoAmI(token: string, fetchImpl: Fetch = fetch): Promise<{ igUserId: string; username: string }> {
  const q = new URLSearchParams({ fields: 'user_id,username', access_token: token });
  const me = await readJson(await fetchImpl(`${GRAPH()}/me?${q.toString()}`));
  const id = me.user_id ?? me.id;
  if (id === undefined || typeof me.username !== 'string') throw new InstagramError('Instagram did not say which account this is.');
  return { igUserId: String(id), username: me.username };
}

async function post(path: string, params: Record<string, string>, token: string, fetchImpl: Fetch): Promise<Record<string, unknown>> {
  const body = new URLSearchParams({ ...params, access_token: token });
  return readJson(await fetchImpl(`${GRAPH()}/${path}`, { method: 'POST', body, headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }));
}

async function waitUntilReady(containerId: string, token: string, fetchImpl: Fetch, sleep: (ms: number) => Promise<void>, tries = 10): Promise<void> {
  for (let i = 0; i < tries; i++) {
    const q = new URLSearchParams({ fields: 'status_code', access_token: token });
    const s = await readJson(await fetchImpl(`${GRAPH()}/${containerId}?${q.toString()}`));
    if (s.status_code === 'FINISHED') return;
    if (s.status_code === 'ERROR' || s.status_code === 'EXPIRED') throw new InstagramError(`Instagram could not prepare the upload (${s.status_code}).`);
    if (i < tries - 1) await sleep(4000);
  }
  throw new InstagramNotReady(containerId);
}

const realSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * Publishes one post: 1 photo, a carousel of 2–10, or one video as a Reel. `containerId` = a container made on an earlier
 * run that was not ready yet (InstagramNotReady), so the upload is not made twice. Returns Instagram's media id and link.
 */
export async function publishPost(
  input: { igUserId: string; token: string; photoUrls: string[]; videoUrl?: string | null; caption: string; containerId?: string | null },
  fetchImpl: Fetch = fetch,
  sleep: (ms: number) => Promise<void> = realSleep,
): Promise<{ mediaId: string; permalink: string | null }> {
  const { igUserId, token, photoUrls, videoUrl, caption } = input;
  let containerId = input.containerId ?? null;
  if (!containerId) {
    if (videoUrl) {
      containerId = String((await post(`${igUserId}/media`, { media_type: 'REELS', video_url: videoUrl, caption }, token, fetchImpl)).id);
    } else if (photoUrls.length === 1) {
      containerId = String((await post(`${igUserId}/media`, { image_url: photoUrls[0], caption }, token, fetchImpl)).id);
    } else if (photoUrls.length > 1) {
      const children: string[] = [];
      for (const url of photoUrls) children.push(String((await post(`${igUserId}/media`, { image_url: url, is_carousel_item: 'true' }, token, fetchImpl)).id));
      for (const c of children) await waitUntilReady(c, token, fetchImpl, sleep);
      containerId = String((await post(`${igUserId}/media`, { media_type: 'CAROUSEL', children: children.join(','), caption }, token, fetchImpl)).id);
    } else {
      throw new InstagramError('A post needs a photo or a video.');
    }
  }
  await waitUntilReady(containerId, token, fetchImpl, sleep, videoUrl ? 8 : 10);
  const published = await post(`${igUserId}/media_publish`, { creation_id: containerId }, token, fetchImpl);
  const mediaId = String(published.id);
  let permalink: string | null = null;
  try {
    const q = new URLSearchParams({ fields: 'permalink', access_token: token });
    const m = await readJson(await fetchImpl(`${GRAPH()}/${mediaId}?${q.toString()}`));
    permalink = typeof m.permalink === 'string' ? m.permalink : null;
  } catch {
    /* the post is up; the link is a courtesy */
  }
  return { mediaId, permalink };
}
