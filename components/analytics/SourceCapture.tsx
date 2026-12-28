'use client';

// Keeps the first-party cookie `ss_src` up to date: where this browser's visits came from (Phase 1a, lib/attribution/touch.ts).
// Runs once per full page load (the root layout stays mounted across in-app navigation, so moving between our own pages is not a
// new visit). No personal data; nothing is sent anywhere — the server reads the cookie only when an enquiry form is sent.
import { useEffect } from 'react';
import { COOKIE_NAME, encodeCookie, maxAgeSeconds, nextCookie, parseCookie, touchFromVisit, trimCookie } from '@/lib/attribution/touch';

function readCookie(): string | undefined {
  const hit = document.cookie.split('; ').find((c) => c.startsWith(`${COOKIE_NAME}=`));
  return hit?.slice(COOKIE_NAME.length + 1);
}

export default function SourceCapture() {
  useEffect(() => {
    try {
      // Staff screens are not visits from outside.
      if (location.pathname.startsWith('/admin')) return;
      const now = Date.now();
      const visit = touchFromVisit(location.href, document.referrer, now, location.hostname);
      const next = trimCookie(nextCookie(parseCookie(readCookie(), now), visit, now));
      const secure = location.protocol === 'https:' ? '; Secure' : '';
      // Max-Age is what is left of the fixed 90 days from the first touch: a later visit never extends it.
      document.cookie = `${COOKIE_NAME}=${encodeCookie(next)}; Max-Age=${maxAgeSeconds(next, now)}; Path=/; SameSite=Lax${secure}`;
    } catch {
      // Never let source tracking break a page.
    }
  }, []);
  return null;
}
