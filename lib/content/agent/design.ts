// The look of the drafting agent's image posts (27 Dec 2026). The founder asked for posts that do not look the same every
// day or look machine-made: each day gets a different palette and layout, always with the brand's own logo (used
// as-is, never redrawn). Pure data + choice logic, so it can be tested without rendering anything.

export type Palette = {
  name: string;
  /** cover and closing slides */
  dark: [string, string, string];
  /** inside slides */
  paper: string;
  ink: string; // body text on paper
  heading: string; // headings on paper
  accent: string; // gold-like accent on dark
  accentInk: string; // accent on paper
  onDark: string; // text on dark
};

export const PALETTES: Palette[] = [
  { name: 'Royal purple', dark: ['#8a5cf6', '#5b21d6', '#3b1497'], paper: '#F6F2FE', ink: '#2a1650', heading: '#4c1d95', accent: '#E8C887', accentInk: '#9B7A3C', onDark: '#FBF6EE' },
  { name: 'Maroon', dark: ['#9e2457', '#6e1238', '#4f0c28'], paper: '#FBF6EE', ink: '#3a1022', heading: '#6e1238', accent: '#E8C887', accentInk: '#9B7A3C', onDark: '#FBF6EE' },
  { name: 'Emerald', dark: ['#1f7a5c', '#0f5a43', '#083b2c'], paper: '#F4F8F3', ink: '#12352a', heading: '#0f5a43', accent: '#E8C887', accentInk: '#8A6A2F', onDark: '#F4F8F3' },
  { name: 'Marigold', dark: ['#f6a43a', '#e07a12', '#b45309'], paper: '#FFF8EE', ink: '#3b1d06', heading: '#9a3412', accent: '#fff3d6', accentInk: '#b45309', onDark: '#fffaf0' },
  { name: 'Navy', dark: ['#2a4a8a', '#162d5e', '#0c1b3d'], paper: '#F5F6FA', ink: '#141e38', heading: '#162d5e', accent: '#E8C887', accentInk: '#8A6A2F', onDark: '#F5F6FA' },
  { name: 'Rose', dark: ['#e48aa3', '#c2577a', '#8f2f52'], paper: '#FFF5F7', ink: '#3d1424', heading: '#8f2f52', accent: '#fff0c9', accentInk: '#a35c2a', onDark: '#fffafb' },
  { name: 'Teal', dark: ['#1b8a8f', '#0f6468', '#084346'], paper: '#F2F8F8', ink: '#0f2f31', heading: '#0f6468', accent: '#f3d79a', accentInk: '#8A6A2F', onDark: '#F2F8F8' },
  { name: 'Wine and ivory', dark: ['#7a2e3a', '#5a1f2a', '#3d121b'], paper: '#FFFDF7', ink: '#2e1a12', heading: '#5a1f2a', accent: '#dcc08a', accentInk: '#8A6A2F', onDark: '#FFFDF7' },
];

/** carousel = cover + one slide per point + closing; poster/quote = one image */
export const LAYOUTS = ['checklist', 'myth_fact', 'tips', 'poster', 'quote'] as const;
export type Layout = (typeof LAYOUTS)[number];

/** A palette for today that is not one of the last few used, so the feed changes colour every day. */
export function pickPalette(recent: string[], seed: number): Palette {
  const fresh = PALETTES.filter((p) => !recent.slice(0, 3).includes(p.name));
  const pool = fresh.length ? fresh : PALETTES;
  return pool[Math.abs(seed) % pool.length];
}

/** The model suggests a layout; we keep it unless the same one ran in the last two posts. */
export function pickLayout(suggested: Layout, recent: string[], seed: number): Layout {
  if (!recent.slice(0, 2).includes(suggested)) return suggested;
  const pool = LAYOUTS.filter((l) => !recent.slice(0, 2).includes(l));
  return pool[Math.abs(seed) % pool.length];
}
