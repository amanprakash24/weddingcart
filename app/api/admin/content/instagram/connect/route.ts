import { randomBytes } from 'crypto';
import { NextResponse } from 'next/server';
import { contentDeskService } from '@/services/contentDesk.service';
import { contentFounder } from '@/lib/content/founder';
import { platformScoped } from '@/lib/ownership/entry';
import { SITE_URL } from '@/lib/site/siteUrl';

// GET /api/admin/content/instagram/connect — sends the founder to Instagram's own sign-in page. A random state is kept in
// a short-lived, http-only cookie and checked when Instagram sends them back (…/callback), so the answer cannot be forged.
const STATE_COOKIE = 'ig_connect_state';

async function handleGET() {
  const who = await contentFounder();
  if ('refused' in who) return who.refused;
  try {
    const state = randomBytes(24).toString('hex');
    const res = NextResponse.redirect(contentDeskService.instagramAuthorizeUrl(state));
    res.cookies.set(STATE_COOKIE, state, { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/api/admin/content/instagram', maxAge: 600 });
    return res;
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Could not start';
    return NextResponse.redirect(`${SITE_URL}/admin/content?error=${encodeURIComponent(message.slice(0, 200))}`);
  }
}

// Record ownership: this route works as Shaadi Shopping (lib/ownership/entry.ts).
export const GET = platformScoped(handleGET);
