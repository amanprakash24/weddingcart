// The site layout adds " | ShaadiShopping" to every page title (app/layout.tsx, title.template). A title that already ends
// with it would show the name twice ("… | ShaadiShopping | ShaadiShopping"), and Google shortens long titles. Use this
// for titles that come from the database (blog seoTitle) or older code.
export function withoutSiteName(title: string): string {
  return title.replace(/\s*[|–—-]\s*shaadi\s*shopping\s*$/i, '').trim();
}
