'use client';

import { useEffect, useRef } from 'react';

// Full-screen photo and video viewers (venue photos, vendor photos, vendor video tour, portfolio photos).
// Above the site's fixed announcement bar (10000) and cart drawer (10001), so nothing covers their close button on a phone.
export const VIEWER_Z_INDEX = 10010;

// While a viewer is open: Escape closes it, and the page behind does not scroll. The site scrolls on <html> (its overflow-x is
// hidden), so both <html> and <body> are held. Closing puts back exactly what was there before (another overlay may have set it),
// and the page stays where it was.
export function useViewer(open: boolean, onClose: () => void) {
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close.current();
    };
    document.addEventListener('keydown', onKey);
    const html = document.documentElement;
    const before = { html: html.style.overflowY, body: document.body.style.overflow };
    html.style.overflowY = 'hidden';
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      html.style.overflowY = before.html;
      document.body.style.overflow = before.body;
    };
  }, [open]);
}
