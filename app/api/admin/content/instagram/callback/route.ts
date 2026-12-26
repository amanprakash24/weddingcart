import { NextRequest, NextResponse } from 'next/server';
import { contentDeskService } from '@/services/contentDesk.service';
import { contentFounder } from '@/lib/content/founder';
import { platformScoped } from '@/lib/ownership/entry';
import { SITE_URL } from '@/lib/site/siteUrl';

// GET /api/admin/content/instagram/callback — Instagram sends the founder back here with a one-time code. The state must
// match the cookie set by …/connect; then the code becomes a long-lived token, stored encrypted.
const STATE_COOKIE = 'ig_connect_state';
const back = (q: string) => `${SITE_URL}/admin/content?${q}`;

async function handleGET(req: NextRequest) {
  const who = await contentFounder();
  if ('refused' in who) return who.refused;
  const p = req.nextUrl.searchParams;
  const expected = req.cookies.get(STATE_COOKIE)?.value;
  const done = (q: string) => {
    const res = NextResponse.redirect(back(q));
    res.cookies.set(STATE_COOKIE, '', { path: '/api/admin/content/instagram', maxAge: 0 });
    return res;
  };
  if (p.get('error')) return done(`error=${encodeURIComponent('Instagram was not connected: ' + (p.get('error_description') || p.get('error') || '').slice(0, 150))}`);
  const code = p.get('code');
  if (!code || !expected || p.get('state') !== expected) return done(`error=${encodeURIComponent('The Instagram sign-in could not be checked. Please press Connect Instagram again.')}`);
  try {
    const r = await contentDeskService.connectInstagram(code, who.userId);
    return done(`connected=${encodeURIComponent(r.name)}`);
  } catch (err) {
    return done(`error=${encodeURIComponent((err instanceof Error ? err.message : 'Instagram was not connected').slice(0, 200))}`);
  }
}

// Record ownership: this route works as Shaadi Shopping (lib/ownership/entry.ts).
export const GET = platformScoped(handleGET);
