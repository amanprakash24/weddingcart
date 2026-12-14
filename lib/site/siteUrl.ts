// The one address of the public site, for canonicals, the sitemap, robots and shared links.
//
// 14 Dec 2026: the live setting (NEXT_PUBLIC_SITE_URL) is https://shaadishopping.com, but that address
// answers with a 301 to https://www.shaadishopping.com. Every canonical, sitemap entry and robots line
// therefore pointed Google at a redirect, which weakens every page in search. The bare domain is now
// read as the www one; any other value (a local or test address) is kept as it is.
export const DEFAULT_SITE_URL = 'https://www.shaadishopping.com';

export function normaliseSiteUrl(raw: string | undefined | null): string {
  const value = (raw ?? '').trim().replace(/\/+$/, '');
  if (!value) return DEFAULT_SITE_URL;
  try {
    const url = new URL(value);
    if (url.hostname === 'shaadishopping.com') return DEFAULT_SITE_URL;
    return url.origin;
  } catch {
    return DEFAULT_SITE_URL;
  }
}

export const SITE_URL = normaliseSiteUrl(process.env.NEXT_PUBLIC_SITE_URL);
