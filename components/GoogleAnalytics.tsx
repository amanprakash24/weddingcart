'use client';

import Script from 'next/script';
import { usePathname } from 'next/navigation';
import { isPrivateLinkPath, PRIVATE_LINK_PATTERN } from '@/lib/proposalPath';

// Google Analytics for the public site. Never loaded on a page whose address carries a private link (proposal, quotation,
// vendor quote, guest RSVP invitation, vendor registration resume — lib/proposalPath.ts isPrivateLinkPath): gtag would report the address, token and all.
//
// Loaded once, it stays in the tab. So the start-up script also switches Google Analytics off (Google's own
// window['ga-disable-<id>'] flag) whenever the address becomes a private link inside the tab — Back from a public page to an RSVP
// page, for example — and on again on a public page. It wraps history.pushState/replaceState and listens for popstate BEFORE
// gtag.js loads, so it runs first, before gtag's own page-view tracking reads the new address. Leaving a private link for a public
// page in that tab reloads the page with Google Analytics still off: otherwise gtag's next page view would carry the private
// address as its referrer (seen on the 28 Dec 2026 check). Public-to-public navigation is unchanged.
export function gaBootScript(id: string): string {
  return `
          window.dataLayer = window.dataLayer || [];
          function gtag(){dataLayer.push(arguments);}
          (function () {
            var privateLink = new RegExp(${JSON.stringify(PRIVATE_LINK_PATTERN)}, 'i');
            var off = ${JSON.stringify(`ga-disable-${id}`)};
            var wasPrivate = privateLink.test(location.pathname);
            function guard() {
              var isPrivate = privateLink.test(location.pathname);
              if (wasPrivate && !isPrivate) { window[off] = true; location.reload(); return; }
              window[off] = isPrivate;
              wasPrivate = isPrivate;
            }
            ['pushState', 'replaceState'].forEach(function (name) {
              var original = history[name];
              history[name] = function () { var result = original.apply(this, arguments); guard(); return result; };
            });
            window.addEventListener('popstate', guard);
            guard();
          })();
          gtag('js', new Date());
          gtag('config', ${JSON.stringify(id)});
        `;
}

export default function GoogleAnalytics({ id }: { id: string }) {
  const pathname = usePathname();
  if (isPrivateLinkPath(pathname)) return null;
  return (
    <>
      <Script src={`https://www.googletagmanager.com/gtag/js?id=${id}`} strategy="afterInteractive" />
      <Script id="google-analytics" strategy="afterInteractive">
        {gaBootScript(id)}
      </Script>
    </>
  );
}
