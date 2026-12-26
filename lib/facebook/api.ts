// Facebook Page publishing for the content desk (27 Dec 2026), through Facebook Login for Business.
// Flow: the founder signs in on facebook.com (authorizeUrl) → we get a code → a short user token → a long-lived user
// token → the Page's own token (GET /me/accounts). A Page token taken from a long-lived user token does not expire;
// it stops working only if the founder changes their password or removes the app, and then they connect again.
// Posting: one photo → POST /{page}/photos · several → each uploaded unpublished, then one /feed post with
// attached_media · a video → POST /{page}/videos with file_url (Facebook fetches it) · no media → /feed text post.
// Server only. Docs: developers.facebook.com/docs/pages-api/posts and /docs/facebook-login/guides/access-tokens.

export const SCOPES = ['pages_show_list', 'pages_read_engagement', 'pages_manage_posts'];
const VERSION = process.env.FACEBOOK_API_VERSION || 'v23.0';
const GRAPH = `https://graph.facebook.com/${VERSION}`;

export type FacebookConfig = { appId: string; appSecret: string; redirectUri: string };
export class FacebookError extends Error {}
type Fetch = typeof fetch;

async function graph<T>(res: Response): Promise<T> {
  const body = (await res.json().catch(() => null)) as (T & { error?: { message?: string; code?: number } }) | null;
  if (!res.ok || !body || body.error) {
    const code = body?.error?.code;
    // 190 = the token is no longer valid (password changed, app removed…)
    if (code === 190) throw new FacebookError('The Facebook connection has stopped working. Connect Facebook again.');
    throw new FacebookError(`Facebook said: ${(body?.error?.message || `error ${res.status}`).slice(0, 300)}`);
  }
  return body;
}

export function authorizeUrl(c: FacebookConfig, state: string): string {
  const q = new URLSearchParams({ client_id: c.appId, redirect_uri: c.redirectUri, state, scope: SCOPES.join(','), response_type: 'code' });
  return `https://www.facebook.com/${VERSION}/dialog/oauth?${q}`;
}

export type FacebookPage = { id: string; name: string; token: string; canPost: boolean };

/** The code from the sign-in → the Pages the founder allowed, each with its own (non-expiring) Page token. */
export async function pagesFromCode(c: FacebookConfig, code: string, fetchImpl: Fetch = fetch): Promise<FacebookPage[]> {
  const short = await graph<{ access_token: string }>(
    await fetchImpl(`${GRAPH}/oauth/access_token?${new URLSearchParams({ client_id: c.appId, client_secret: c.appSecret, redirect_uri: c.redirectUri, code })}`),
  );
  const long = await graph<{ access_token: string }>(
    await fetchImpl(`${GRAPH}/oauth/access_token?${new URLSearchParams({ grant_type: 'fb_exchange_token', client_id: c.appId, client_secret: c.appSecret, fb_exchange_token: short.access_token })}`),
  );
  const r = await graph<{ data: { id: string; name: string; access_token?: string; tasks?: string[] }[] }>(
    await fetchImpl(`${GRAPH}/me/accounts?${new URLSearchParams({ fields: 'id,name,access_token,tasks', limit: '100', access_token: long.access_token })}`),
  );
  return (r.data ?? [])
    .filter((p) => p.access_token)
    .map((p) => ({ id: p.id, name: p.name, token: p.access_token as string, canPost: !p.tasks || p.tasks.includes('CREATE_CONTENT') || p.tasks.includes('MANAGE') }));
}

/** Which Page to post to: the only one allowed, else the one called "Shaadi Shopping". */
export function pickPage(pages: FacebookPage[]): FacebookPage {
  const usable = pages.filter((p) => p.canPost);
  if (usable.length === 0) throw new FacebookError('No Facebook Page you can post on was allowed. Connect again and tick the Shaadi Shopping Page.');
  if (usable.length === 1) return usable[0];
  const ss = usable.filter((p) => /shaadi\s*shopping/i.test(p.name));
  if (ss.length === 1) return ss[0];
  throw new FacebookError('More than one Page was allowed. Connect again and tick only the Shaadi Shopping Page.');
}

/** Still working? (checked on the scheduled run, so a broken connection shows up before a post fails) */
export async function pageName(pageId: string, token: string, fetchImpl: Fetch = fetch): Promise<string> {
  return (await graph<{ name: string }>(await fetchImpl(`${GRAPH}/${pageId}?${new URLSearchParams({ fields: 'name', access_token: token })}`))).name;
}

function post(fetchImpl: Fetch, path: string, params: Record<string, string>) {
  return fetchImpl(`${GRAPH}/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(params) });
}

export async function publishPost(
  input: { pageId: string; token: string; photoUrls: string[]; videoUrl?: string | null; caption: string },
  fetchImpl: Fetch = fetch,
): Promise<{ postId: string; permalink: string | null }> {
  const { pageId, token, photoUrls, videoUrl, caption } = input;
  let postId: string;
  if (videoUrl) {
    const v = await graph<{ id: string }>(await post(fetchImpl, `${pageId}/videos`, { file_url: videoUrl, description: caption, published: 'true', access_token: token }));
    // a video's page is /{video id}; Facebook keeps processing it for a few minutes after this
    return { postId: v.id, permalink: `https://www.facebook.com/${pageId}/videos/${v.id}` };
  }
  if (photoUrls.length === 1) {
    const p = await graph<{ id: string; post_id?: string }>(await post(fetchImpl, `${pageId}/photos`, { url: photoUrls[0], caption, published: 'true', access_token: token }));
    postId = p.post_id || p.id;
  } else {
    const media: string[] = [];
    for (const url of photoUrls) {
      const p = await graph<{ id: string }>(await post(fetchImpl, `${pageId}/photos`, { url, published: 'false', access_token: token }));
      media.push(p.id);
    }
    const params: Record<string, string> = { message: caption, access_token: token };
    media.forEach((id, i) => { params[`attached_media[${i}]`] = JSON.stringify({ media_fbid: id }); });
    postId = (await graph<{ id: string }>(await post(fetchImpl, `${pageId}/feed`, params))).id;
  }
  let permalink: string | null = null;
  try {
    permalink = (await graph<{ permalink_url?: string }>(await fetchImpl(`${GRAPH}/${postId}?${new URLSearchParams({ fields: 'permalink_url', access_token: token })}`))).permalink_url ?? null;
  } catch {
    // the post is out; a missing link is not a failure
  }
  return { postId, permalink };
}
