// The site layout adds " | ShaadiShopping" to every page title (app/layout.tsx, title.template). A title that already ends
// with it would show the name twice ("… | ShaadiShopping | ShaadiShopping"), and Google shortens long titles. Use this
// for titles that come from the database (blog seoTitle) or older code.
export function withoutSiteName(title: string): string {
  return title.replace(/\s*[|–—-]\s*shaadi\s*shopping\s*$/i, '').trim();
}

// Most posts carry the year they were written in ("… in Patna 2025 — Pricing & Tips"). Once that year is over it makes the page look
// out of date in search, so a single past year is left out when shown (1 Jan 2027). A later year is never put in its place: that would
// claim an update nobody made. Years that say what the post is about are kept: a range ("2025–2026", "2026 & 2027").
export function withoutPastYear(title: string, now: Date = new Date()): string {
  const years = title.match(/\b202\d\b/g) ?? [];
  if (years.length !== 1 || Number(years[0]) >= now.getFullYear() || /202\d\s*[–-]\s*\d{2}\b/.test(title)) return title;
  return title
    .replace(new RegExp(`\\(\\s*${years[0]}\\s*\\)|\\b${years[0]}\\b`), '')
    .replace(/\s{2,}/g, ' ')
    .replace(/\s+([,:?!)])/g, '$1')
    .replace(/\(\s+/g, '(')
    .replace(/[\s,|–—-]+$/, '')
    .trim();
}

// The site name is added only when the whole title still fits what Google shows (about 60 characters); Google names the site above the
// result anyway. For titles from the database, which are often long.
export function searchTitle(title: string): string | { absolute: string } {
  return `${title} | ShaadiShopping`.length <= 60 ? title : { absolute: title };
}
