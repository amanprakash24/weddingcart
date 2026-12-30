// The digital invitations made for clients: static pages in public/invitations/<folder>/index.html, opened at /invitations/<name>
// (app/invitations/[slug]/route.ts). Pure.

/** Older addresses that open the same invitation. */
const SAME_AS: Record<string, string> = { 'kb-engagement': 'braj-aakriti' };

/** Shown in place of an invitation that is turned off. Not an invitation itself. */
export const HOLDING_PAGE = 'paused';

/** The folder an address opens — also the name an invitation is turned off by, so every address of it goes off together. */
export function invitationFolder(slug: string): string | null {
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) || slug.length > 80 || slug === HOLDING_PAGE) return null;
  return Object.hasOwn(SAME_AS, slug) ? SAME_AS[slug] : slug;
}
