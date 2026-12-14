// My Wedding banner background (7 Dec 2026, founder: "give here access to change the background"). The couple picks one of a few
// ready designs or uploads their own photo; only the couple's own login may change it (familyAccess 'banner'). Pure.
// A photo always sits under a dark layer so the names stay readable; a ready design is a gradient with the brand mark.

export const BANNER_UPLOAD_FOLDER = 'shaadishopping/wedding-banner';
export const BANNER_MAX_EDGE = 2000; // the stored copy's longest side
export const BANNER_DEFAULT = 'night';

export const BANNER_THEMES = {
  night: { label: 'Night', background: 'var(--color-bg-inverse)' },
  gold: { label: 'Gold', background: 'linear-gradient(120deg,#3B2A12 0%,#7A5A1E 55%,#B08D55 100%)' },
  rose: { label: 'Rose', background: 'linear-gradient(120deg,#4A1028 0%,#8B1A4A 55%,#C2497A 100%)' },
  marigold: { label: 'Marigold', background: 'linear-gradient(120deg,#5A2A05 0%,#B45309 55%,#F59E0B 100%)' },
  royal: { label: 'Royal blue', background: 'linear-gradient(120deg,#0B1B4A 0%,#1E3A8A 55%,#4F46E5 100%)' },
  mehndi: { label: 'Mehndi green', background: 'linear-gradient(120deg,#1A2E12 0%,#3F6212 55%,#65A30D 100%)' },
} as const;
export type BannerTheme = keyof typeof BANNER_THEMES;

export const isBannerTheme = (v: unknown): v is BannerTheme => typeof v === 'string' && Object.hasOwn(BANNER_THEMES, v);

/** What the banner shows: the couple's photo if set, else their design, else the default. Unknown stored values fall back. */
export function bannerLook(b: { theme: string | null; imageUrl: string | null } | null | undefined): { imageUrl: string | null; background: string; theme: BannerTheme } {
  const theme = isBannerTheme(b?.theme) ? b.theme : BANNER_DEFAULT;
  return { imageUrl: b?.imageUrl || null, background: BANNER_THEMES[theme].background, theme };
}
