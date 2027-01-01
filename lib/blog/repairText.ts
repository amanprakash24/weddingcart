// Five older posts were saved with the wrong text encoding: "₹" became "?" and dashes became U+FFFD ("?2,500 � ?8,000"), and that is
// what families and Google saw (1 Jan 2027). The lost characters are certain from what stands around them, so they are put back when a
// post is read. The admin editor reads the same repaired text, so saving a post there keeps it. Pure.
const LOST = '\uFFFD';

export function repairText(text: string): string {
  return text
    .replace(/(?<![\p{L}\p{N}])\?(?=\d)/gu, '₹')
    .replace(new RegExp(`\\b([dD])${LOST}cor`, 'g'), '$1écor')
    .replace(new RegExp(`(\\d[\\d,]*(?:\\s?(?:lakh|crore))?\\+?) ${LOST} (?=₹?\\d)`, 'gi'), '$1 – ')
    .replaceAll(` ${LOST} `, ' — ')
    .replaceAll(LOST, '–');
}

type BlogText = { title: string; excerpt: string; content: string; seoTitle: string; seoDescription: string };

/** Only a post that really lost characters is touched: a "?" before a number elsewhere is left alone. */
export function repairBlog<T extends BlogText>(blog: T): T {
  const parts = [blog.title, blog.excerpt, blog.content, blog.seoTitle, blog.seoDescription];
  if (!parts.some((p) => p?.includes(LOST))) return blog;
  const [title, excerpt, content, seoTitle, seoDescription] = parts.map((p) => repairText(p ?? ''));
  return { ...blog, title, excerpt, content, seoTitle, seoDescription };
}
