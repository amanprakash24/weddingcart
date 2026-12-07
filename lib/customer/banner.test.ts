import { expect, test } from 'bun:test';
import { BANNER_THEMES, bannerLook, isBannerTheme } from './banner';

test('themes: only the listed ones', () => {
  expect(isBannerTheme('gold')).toBe(true);
  expect(isBannerTheme('toString')).toBe(false);
  expect(isBannerTheme('purple')).toBe(false);
  expect(isBannerTheme(null)).toBe(false);
});

test('look: photo first, then design, then the default', () => {
  expect(bannerLook(null)).toEqual({ imageUrl: null, background: BANNER_THEMES.night.background, theme: 'night' });
  expect(bannerLook({ theme: 'rose', imageUrl: null }).background).toBe(BANNER_THEMES.rose.background);
  expect(bannerLook({ theme: 'nope', imageUrl: null }).theme).toBe('night');
  expect(bannerLook({ theme: 'gold', imageUrl: 'https://x/y.jpg' })).toMatchObject({ imageUrl: 'https://x/y.jpg', theme: 'gold' });
});
