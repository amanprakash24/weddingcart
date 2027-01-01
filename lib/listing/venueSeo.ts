// A venue page's search title and description (23 Dec 2026). Families search a venue by name and want the price, the photos and
// the reviews — so those come first, short enough that Google does not cut them off (title ~60 with " | ShaadiShopping", description
// ~160). Only facts the listing really has: no price, rating or capacity is shown when the venue has not given it.
const TITLE_MAX = 62 - ' | ShaadiShopping'.length; // the layout adds the site name

export function venueSeoTitle(v: { name: string; place: string }): string {
  const area = v.place.replace(/,\s*Patna$/i, '').trim();
  const inPatna = /\bPatna$/i.test(v.place.trim());
  const options = [
    `${v.name}, ${area} — Price, Photos & Reviews`,
    `${v.name} Patna — Price, Photos & Reviews`,
    `${v.name}, ${area} — Price & Photos`,
    ...(inPatna && !/\bPatna\b/i.test(v.name) ? [`${v.name}, Patna — Price & Photos`] : []),
    `${v.name} — Price & Photos`,
  ];
  return options.find((t) => t.length <= TITLE_MAX) ?? v.name;
}

export function venueSeoDescription(v: { name: string; place: string; starting: string | null; guests: string | null; rating: { value: string; count: number } | null }): string {
  const facts = [
    v.starting ? `from ${v.starting}` : null,
    v.guests ? v.guests.replace(/^Up to/i, 'up to') + ' guests' : null,
    v.rating ? `rated ${v.rating.value}★ (${v.rating.count} reviews)` : null,
  ].filter(Boolean);
  const lead = `${v.name}, ${v.place}${facts.length ? `: ${facts.join(' · ')}.` : '.'}`;
  const tail = ' See photos, halls and menus, and check your date free with a Wedding Expert.';
  const short = ' Check your date free with a Wedding Expert.';
  return lead.length + tail.length <= 160 ? lead + tail : lead + short;
}
